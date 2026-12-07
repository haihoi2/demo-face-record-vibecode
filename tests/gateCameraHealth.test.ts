/** #597 gate camera notices and #598 memory notice: pure decisions and server wiring. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import {
  cameraHealthPayload,
  cameraHealthStep,
  durationVi,
  initialCameraHealth,
  memoryLogLine,
  memoryWarnPayload,
  memoryWarnStep,
  rssWarnPayload,
  rssWarnStep,
} from "../src/server/gateCameraHealth";
import { ALERT_ROUTES, DEFAULT_ROUTES } from "../src/server/notificationChannels";
import { CHANNEL_USES, USE_LABEL } from "../src/utils/notificationChannels";

const MIN = 60_000;
const AFTER = 10 * MIN;

function run(samples: Array<[number, boolean]>) {
  let track = initialCameraHealth();
  const notices: any[] = [];
  for (const [t, streaming] of samples) {
    const step = cameraHealthStep(track, streaming, t, AFTER);
    track = step.track;
    if (step.notice) notices.push({ at: t, ...step.notice });
  }
  return { track, notices };
}

describe("camera health step", () => {
  it("a camera that streams sends nothing", () => {
    assert.deepEqual(run([[0, true], [MIN, true], [60 * MIN, true]]).notices, []);
  });

  it("a short reconnect under the limit sends nothing", () => {
    assert.deepEqual(run([[0, true], [MIN, false], [9 * MIN, false], [10 * MIN, true]]).notices, []);
  });

  it("down past the limit: one notice with the start of the outage, then nothing more while it stays down", () => {
    const { notices, track } = run([[0, true], [MIN, false], [5 * MIN, false], [11 * MIN, false], [30 * MIN, false], [25 * 60 * MIN, false]]);
    assert.deepEqual(notices, [{ at: 11 * MIN, kind: "offline", sinceMs: MIN }]);
    assert.equal(track.state, "offline");
  });

  it("back after a down notice: one back notice with the outage length", () => {
    const { notices, track } = run([[0, true], [MIN, false], [11 * MIN, false], [91 * MIN, true], [92 * MIN, true]]);
    assert.deepEqual(notices.map((n) => n.kind), ["offline", "online"]);
    assert.equal(notices[1].downMs, 90 * MIN);
    assert.deepEqual(track, { state: "online", badSinceMs: null });
  });

  it("a camera that never connects after a restart is reported too", () => {
    const { notices } = run([[0, false], [5 * MIN, false], [10 * MIN, false]]);
    assert.deepEqual(notices, [{ at: 10 * MIN, kind: "offline", sinceMs: 0 }]);
  });

  it("a flapping camera does not restart the clock on each poll, only a streaming poll resets it", () => {
    const { notices } = run([[0, false], [4 * MIN, true], [5 * MIN, false], [14 * MIN, false], [15 * MIN, false]]);
    assert.deepEqual(notices, [{ at: 15 * MIN, kind: "offline", sinceMs: 5 * MIN }]);
  });
});

describe("camera health text", () => {
  it("durations read as Vietnamese hours and minutes", () => {
    assert.equal(durationVi(40_000), "40 giây");
    assert.equal(durationVi(12 * MIN), "12 phút");
    assert.equal(durationVi(120 * MIN), "2 giờ");
    assert.equal(durationVi((25 * 60 + 24) * MIN + 30_000), "25 giờ 24 phút");
  });

  it("down and back messages name the gate and local time, never an address or error", () => {
    const since = Date.parse("2026-11-28T10:08:00Z");
    const down = cameraHealthPayload({ kind: "offline", sinceMs: since }, "Cổng ra", since + 11 * MIN, "https://gw.example/#cameras");
    assert.match(down.text, /Camera Cổng ra MẤT KẾT NỐI từ 17:08 28\/11 \(đã 11 phút\)/);
    assert.match(down.text, /\[Mở trang Cổng & camera\]\(https:\/\/gw\.example\/#cameras\)/);
    const back = cameraHealthPayload({ kind: "online", downMs: (25 * 60 + 25) * MIN }, "Cổng ra", Date.parse("2026-11-29T11:33:00Z"), "");
    assert.equal(back.text, "✅ Camera Cổng ra đã hoạt động lại lúc 18:33 29/11, sau 25 giờ 25 phút mất kết nối.");
    const named = cameraHealthPayload({ kind: "online", downMs: 2 * MIN }, "Camera Cổng Ra (Exit Gate B2)", Date.parse("2026-12-06T05:13:00Z"), "");
    assert.match(named.text, /^✅ Camera Cổng Ra \(Exit Gate B2\) đã hoạt động lại/, "no doubled 'Camera Camera'");
    for (const t of [down.text, back.text, JSON.stringify(down.attachments)]) {
      assert.doesNotMatch(t, /rtsp|\d+\.\d+\.\d+\.\d+|timeout|ffmpeg/i);
    }
  });
});

describe("memory notice", () => {
  const GB = 1024 ** 3;
  const s = (used: number) => ({ heapUsedBytes: used * GB, heapLimitBytes: 4 * GB, rssBytes: 6 * GB });

  it("warns once when heap crosses the line, re-arms only well below it", () => {
    let armed = true;
    const out: boolean[] = [];
    for (const used of [2, 3.3, 3.5, 3.6, 3.3, 2.9, 3.5]) {
      const step = memoryWarnStep(armed, s(used), 0.85);
      armed = step.armed;
      out.push(step.warn);
    }
    assert.deepEqual(out, [false, false, true, false, false, false, true]);
  });

  it("0 percent turns it off, and an unknown limit never warns", () => {
    assert.equal(memoryWarnStep(true, s(3.9), 0).warn, false);
    assert.equal(memoryWarnStep(true, { heapUsedBytes: 1, heapLimitBytes: 0, rssBytes: 1 }, 0.85).warn, false);
  });

  it("log line and message carry MB, percent and uptime", () => {
    assert.equal(memoryLogLine(s(3.5), 8.6 * 3600), "[Memory] heap 3584/4096 MB (88%), rss 6144 MB, uptime 8.6 h");
    const p = memoryWarnPayload(s(3.5), 8.5 * 24 * 3600, Date.parse("2026-12-06T04:00:00Z"));
    assert.match(p.text, /dùng 88% \(3584\/4096 MB\) lúc 11:00 06\/12, sau 204 giờ chạy liên tục/);
  });
});

describe("routing and server wiring", () => {
  it("camera health is its own alert type, on the shared channel by default, with a UI label", () => {
    assert.ok(ALERT_ROUTES.includes("cameraHealth"));
    assert.equal(DEFAULT_ROUTES.cameraHealth, "eton-default");
    assert.ok(CHANNEL_USES.includes("cameraHealth"));
    assert.equal(USE_LABEL.cameraHealth, "Camera cổng mất kết nối");
  });

  const server = fs.readFileSync("server.ts", "utf8");
  it("server polls the real-time reader and posts on the cameraHealth route", () => {
    assert.match(server, /envInt\("GATE_CAMERA_OFFLINE_AFTER_SECONDS", 600, 0, 86_400\)/);
    assert.match(server, /envInt\("MEMORY_WARN_PERCENT", 85, 0, 99\)/);
    assert.match(server, /cameraHealthStep\([^;]*reader\.getState\(\)\.status === "streaming"/);
    assert.match(server, /currentRouteTarget\("cameraHealth"\)/);
    assert.match(server, /v8\.getHeapStatistics\(\)\.heap_size_limit/);
  });
});

describe("RSS memory notice (#598: the growth is native, not heap)", () => {
  const GB = 1024 ** 3;
  const s = (rssGb: number) => ({ heapUsedBytes: 80 * 1024 ** 2, heapLimitBytes: 4 * GB, rssBytes: rssGb * GB });
  it("warns once at the threshold and re-arms only below 90 %", () => {
    let armed = true;
    const warns: number[] = [];
    for (const r of [3.4, 7.9, 8, 8.5, 7.3, 8.2, 7.1, 8.1]) {
      const st = rssWarnStep(armed, r * GB, 8 * GB);
      armed = st.armed;
      if (st.warn) warns.push(r);
    }
    assert.deepEqual(warns, [8, 8.1]);
  });
  it("0 turns it off", () => {
    assert.equal(rssWarnStep(true, 100 * GB, 0).warn, false);
  });
  it("the heap ratio alone would never fire on the 06/12 numbers", () => {
    assert.equal(memoryWarnStep(true, s(7.7), 0.85).warn, false);
    assert.equal(rssWarnStep(true, s(7.7).rssBytes, 7 * GB).warn, true);
  });
  it("chat text names MB used, the threshold and the uptime, no host details", () => {
    const p = rssWarnPayload(s(8.25), 8 * GB, (220 * 60 + 48) * 60, Date.parse("2026-12-15T20:30:00Z"));
    assert.equal(p.text, "⚠️ Máy chủ nhận diện đang dùng 8448 MB bộ nhớ (ngưỡng cảnh báo 8192 MB) lúc 03:30 16/12, sau 220 giờ 48 phút chạy liên tục. Nên khởi động lại vào giờ vắng.");
    assert.equal(p.attachments[0].title, "Bộ nhớ máy chủ");
  });
  it("server.ts wires MEMORY_WARN_RSS_MB into the 60 s check", () => {
    const src = fs.readFileSync("server.ts", "utf8");
    assert.match(src, /MEMORY_WARN_RSS_MB = envInt\("MEMORY_WARN_RSS_MB", 8192, 0,/);
    assert.match(src, /rssWarnStep\(rssWarnArmed, s\.rssBytes, rssWarnBytes\)/);
  });
});
