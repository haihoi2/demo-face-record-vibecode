import test, { describe } from "node:test";
import assert from "node:assert/strict";

import { observeFramesBounded } from "../src/server/doorScanFrames.ts";

const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("observeFramesBounded (#605)", () => {
  test("results stay index-aligned with the frames even when later frames finish first", async () => {
    const delays = [40, 5, 20];
    const out = await observeFramesBounded(delays, async (d, i) => { await tick(d); return `frame${i}`; }, 3);
    assert.deepEqual(out, ["frame0", "frame1", "frame2"]);
  });

  test("never more than `concurrency` frames in flight; 2 frames at 2 run together", async () => {
    for (const [n, limit, expectMax] of [[2, 2, 2], [5, 2, 2], [5, 4, 4], [3, 8, 3]] as const) {
      let inFlight = 0, maxInFlight = 0;
      await observeFramesBounded(Array.from({ length: n }, (_, i) => i), async () => {
        inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
        await tick(10);
        inFlight--;
      }, limit);
      assert.equal(maxInFlight, expectMax, `n=${n} limit=${limit}`);
    }
  });

  test("concurrency 1 is the old serial loop: each frame starts after the previous one ended", async () => {
    const log: string[] = [];
    await observeFramesBounded([0, 1, 2], async (_, i) => { log.push(`start${i}`); await tick(5); log.push(`end${i}`); }, 1);
    assert.deepEqual(log, ["start0", "end0", "start1", "end1", "start2", "end2"]);
  });

  test("invalid concurrency falls back to serial; no frames is an empty result", async () => {
    for (const bad of [0, -3, NaN, Infinity]) {
      let inFlight = 0, maxInFlight = 0;
      await observeFramesBounded([1, 2, 3], async () => { inFlight++; maxInFlight = Math.max(maxInFlight, inFlight); await tick(2); inFlight--; }, bad);
      assert.equal(maxInFlight, 1, String(bad));
    }
    assert.deepEqual(await observeFramesBounded([], async () => 1, 2), []);
  });

  test("a rejected frame rejects the call (observeFrame itself never throws)", async () => {
    await assert.rejects(observeFramesBounded([1, 2], async (x) => { if (x === 2) throw new Error("boom"); return x; }, 2), /boom/);
  });
});
