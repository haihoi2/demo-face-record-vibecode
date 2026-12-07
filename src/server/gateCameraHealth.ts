/**
 * Gate camera health notices (Taiga #597) and the server memory notice (#598).
 *
 * A gate camera that stays off the air is silent: no recognitions, no
 * messages, nothing in the chat. On 28-29/11 the exit camera was unreachable
 * for 25 h and nobody was told. This module decides, from the real-time
 * reader's state, when to send ONE "camera down" notice and ONE "camera back"
 * notice. It has no timers and no I/O: server.ts polls it and posts.
 */

export type CameraHealthState = "unknown" | "online" | "offline";

export interface CameraHealthTrack {
  state: CameraHealthState;
  /** When the camera was first seen not streaming in this outage (ms), or null while streaming. */
  badSinceMs: number | null;
}

export interface CameraHealthStep {
  track: CameraHealthTrack;
  /** "offline": send the down notice. "online": send the back notice (downMs = outage length). */
  notice: { kind: "offline"; sinceMs: number } | { kind: "online"; downMs: number } | null;
}

export const initialCameraHealth = (): CameraHealthTrack => ({ state: "unknown", badSinceMs: null });

/**
 * One poll. `streaming` is the reader's status === "streaming". A notice is
 * sent only after the camera has been down for offlineAfterMs without a break,
 * so a short reconnect never pages anyone; "back" is sent only after a "down".
 */
export function cameraHealthStep(
  prev: CameraHealthTrack,
  streaming: boolean,
  nowMs: number,
  offlineAfterMs: number,
): CameraHealthStep {
  if (streaming) {
    if (prev.state === "offline" && prev.badSinceMs !== null) {
      return { track: { state: "online", badSinceMs: null }, notice: { kind: "online", downMs: Math.max(0, nowMs - prev.badSinceMs) } };
    }
    return { track: { state: "online", badSinceMs: null }, notice: null };
  }
  const badSinceMs = prev.badSinceMs ?? nowMs;
  if (prev.state !== "offline" && nowMs - badSinceMs >= offlineAfterMs) {
    return { track: { state: "offline", badSinceMs }, notice: { kind: "offline", sinceMs: badSinceMs } };
  }
  return { track: { state: prev.state, badSinceMs }, notice: null };
}

const TIME_ZONE = "Asia/Ho_Chi_Minh";
function clockDay(ms: number): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE, hour12: false, hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit",
  }).formatToParts(new Date(ms));
  const get = (type: string) => parts.find((p) => p.type === type)?.value || "";
  return `${get("hour")}:${get("minute")} ${get("day")}/${get("month")}`;
}

/** "25 giờ 24 phút", "12 phút", "40 giây". */
export function durationVi(ms: number): string {
  const totalMin = Math.floor(Math.max(0, ms) / 60_000);
  if (totalMin < 1) return `${Math.max(0, Math.round(ms / 1000))} giây`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (!h) return `${m} phút`;
  return m ? `${h} giờ ${m} phút` : `${h} giờ`;
}

/** Eton chat body. No camera address, no error text (it can carry the host). */
export function cameraHealthPayload(
  notice: NonNullable<CameraHealthStep["notice"]>,
  gateLabel: string,
  nowMs: number,
  link: string,
) {
  // Gate labels often start with "Camera" already ("Camera Cổng Ra (Exit Gate B2)").
  const cam = /^camera\b/i.test(gateLabel.trim()) ? gateLabel.trim() : `Camera ${gateLabel}`;
  const text = notice.kind === "offline"
    ? `⚠️ ${cam} MẤT KẾT NỐI từ ${clockDay(notice.sinceMs)} (đã ${durationVi(nowMs - notice.sinceMs)}). Cổng này không nhận diện được ai cho tới khi camera hoạt động lại.`
    : `✅ ${cam} đã hoạt động lại lúc ${clockDay(nowMs)}, sau ${durationVi(notice.downMs)} mất kết nối.`;
  return {
    text: link ? `${text}\n[Mở trang Cổng & camera](${link})` : text,
    attachments: [{
      title: "Tình trạng camera cổng",
      text: notice.kind === "offline"
        ? "Kiểm tra camera, đầu ghi và đường mạng tới camera."
        : "Nhận diện tại cổng đã chạy lại bình thường.",
    }],
  };
}

// ---- Server memory (#598) ----

export interface MemorySample {
  heapUsedBytes: number;
  heapLimitBytes: number;
  rssBytes: number;
}

const mb = (b: number) => Math.round(b / (1024 * 1024));

export function memoryLogLine(s: MemorySample, uptimeSec: number): string {
  const pct = s.heapLimitBytes > 0 ? Math.round((s.heapUsedBytes / s.heapLimitBytes) * 100) : 0;
  return `[Memory] heap ${mb(s.heapUsedBytes)}/${mb(s.heapLimitBytes)} MB (${pct}%), rss ${mb(s.rssBytes)} MB, uptime ${Math.round(uptimeSec / 3600 * 10) / 10} h`;
}

/**
 * Hysteresis: warn once when heap use crosses warnRatio, re-arm only after it
 * drops below warnRatio - 0.1 (a restart, or a big collection).
 */
export function memoryWarnStep(armed: boolean, s: MemorySample, warnRatio: number): { armed: boolean; warn: boolean } {
  if (!(s.heapLimitBytes > 0) || !(warnRatio > 0)) return { armed, warn: false };
  const ratio = s.heapUsedBytes / s.heapLimitBytes;
  if (armed && ratio >= warnRatio) return { armed: false, warn: true };
  if (!armed && ratio < warnRatio - 0.1) return { armed: true, warn: false };
  return { armed, warn: false };
}

export function memoryWarnPayload(s: MemorySample, uptimeSec: number, nowMs: number) {
  const pct = Math.round((s.heapUsedBytes / s.heapLimitBytes) * 100);
  return {
    text: `⚠️ Bộ nhớ máy chủ nhận diện đã dùng ${pct}% (${mb(s.heapUsedBytes)}/${mb(s.heapLimitBytes)} MB) lúc ${clockDay(nowMs)}, sau ${durationVi(uptimeSec * 1000)} chạy liên tục. Nên khởi động lại vào giờ vắng trước khi máy chủ tự dừng vì hết bộ nhớ.`,
    attachments: [{ title: "Bộ nhớ máy chủ", text: "Khi hết bộ nhớ, máy chủ tự khởi động lại và ngắt nhận diện khoảng 20 giây vào thời điểm bất kỳ." }],
  };
}

/**
 * Whole-process memory (RSS). On this site the growth is native (ONNX
 * sessions, frame buffers), not the V8 heap: after 9 h the heap was 79 MB
 * (2 %) while RSS was 3.4 GB, and RSS was 7.7 GB before the 06/12 restart.
 * Warn once at warnBytes; re-arm only after RSS drops below 90 % of it.
 */
export function rssWarnStep(armed: boolean, rssBytes: number, warnBytes: number): { armed: boolean; warn: boolean } {
  if (!(warnBytes > 0) || !(rssBytes >= 0)) return { armed, warn: false };
  if (armed && rssBytes >= warnBytes) return { armed: false, warn: true };
  if (!armed && rssBytes < warnBytes * 0.9) return { armed: true, warn: false };
  return { armed, warn: false };
}

export function rssWarnPayload(s: MemorySample, warnBytes: number, uptimeSec: number, nowMs: number) {
  return {
    text: `⚠️ Máy chủ nhận diện đang dùng ${mb(s.rssBytes)} MB bộ nhớ (ngưỡng cảnh báo ${mb(warnBytes)} MB) lúc ${clockDay(nowMs)}, sau ${durationVi(uptimeSec * 1000)} chạy liên tục. Nên khởi động lại vào giờ vắng.`,
    attachments: [{ title: "Bộ nhớ máy chủ", text: "Bộ nhớ tăng dần theo thời gian chạy. Khởi động lại mất khoảng 20 giây, nhận diện tạm dừng trong lúc đó." }],
  };
}
