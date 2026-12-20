/**
 * Recognition area of a gate scan (US #422): with `roiLimitsScan` a stream's
 * area also bounds the gate scan - the path that can open a door - and the
 * dashboard draws that boundary for the people watching the gate.
 */
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { faceInGateArea } from "../src/server/pipeline/gateArea";
import { streamScanArea } from "../src/utils/gateArea";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const AREA = { x: 0.25, y: 0.5, w: 0.5, h: 0.5 };
/** A 100 px box centred on (cx, cy) in a 1920x1080 picture. */
const boxAt = (cx: number, cy: number) => [cx - 50, cy - 50, cx + 50, cy + 50];

describe("faceInGateArea", () => {
  it("keeps a face whose centre is inside the area", () => {
    assert.equal(faceInGateArea(boxAt(960, 810), 1920, 1080, AREA), true);
  });

  it("drops a face whose centre is outside, even when its box overlaps the area", () => {
    assert.equal(faceInGateArea(boxAt(960, 500), 1920, 1080, AREA), false, "above the area, box crosses the edge");
    assert.equal(faceInGateArea(boxAt(100, 810), 1920, 1080, AREA), false, "left of the area");
    assert.equal(faceInGateArea(boxAt(1800, 810), 1920, 1080, AREA), false, "right of the area");
  });

  it("counts the edges as inside", () => {
    assert.equal(faceInGateArea(boxAt(480, 540), 1920, 1080, AREA), true, "top-left corner");
    assert.equal(faceInGateArea(boxAt(1440, 1080), 1920, 1080, AREA), true, "bottom-right corner");
  });

  it("leaves nothing out without an area, a box or a picture size", () => {
    assert.equal(faceInGateArea(boxAt(10, 10), 1920, 1080, null), true);
    assert.equal(faceInGateArea(boxAt(10, 10), 1920, 1080, undefined), true);
    assert.equal(faceInGateArea(null, 1920, 1080, AREA), true);
    assert.equal(faceInGateArea([1, 2], 1920, 1080, AREA), true);
    assert.equal(faceInGateArea(boxAt(10, 10), 0, 0, AREA), true);
    assert.equal(faceInGateArea([NaN, 0, 10, 10], 1920, 1080, AREA), true);
  });
});

describe("streamScanArea (what the dashboard draws)", () => {
  it("is the stream's area only when the stream limits scans to it", () => {
    assert.deepEqual(streamScanArea({ roi: AREA, roiLimitsScan: true }), AREA);
    assert.equal(streamScanArea({ roi: AREA }), null);
    assert.equal(streamScanArea({ roi: AREA, roiLimitsScan: false }), null);
    assert.equal(streamScanArea({ roi: AREA, roiLimitsScan: "true" }), null, "only the boolean true");
  });

  it("is null without a real area", () => {
    assert.equal(streamScanArea({ roiLimitsScan: true }), null);
    assert.equal(streamScanArea({ roi: null, roiLimitsScan: true }), null);
    assert.equal(streamScanArea({ roi: { x: 0, y: 0, w: 1, h: 1 }, roiLimitsScan: true }), null, "whole picture");
    assert.equal(streamScanArea(null), null);
  });
});

describe("gate scan obeys the area only when asked", () => {
  const server = read("server.ts");

  it("filters observations through the area before any matching", () => {
    assert.match(server, /const scanArea = target\.roiLimitsScan === true \? normalizeGateArea\(target\.roi\) \?\? null : null;/);
    assert.match(server, /observed\.filter\(\(o\) => faceInGateArea\(o\.face\.box, o\.width, o\.height, scanArea\)\)/);
    assert.match(server, /const observed = await observeInArea\(g\.jpeg, i\);/);
    assert.match(server, /extras\.map\(\(g, k\) => observeInArea\(g\.jpeg!, base \+ k\)\)/);
  });

  it("calls the raw observer from the area wrapper only, inside the gate scan", () => {
    const start = server.indexOf("async function performGateScan");
    const end = server.indexOf("async function runGateWatchTick");
    assert.ok(start > 0 && end > start);
    const calls = server.slice(start, end).match(/observeFrame\(/g) || [];
    assert.equal(calls.length, 1, "every scan observation goes through observeInArea");
  });

  it("stores the limit only as an explicit true and reports what it left out", () => {
    assert.match(server, /\.\.\.\(raw\?\.roiLimitsScan === true \? \{ roiLimitsScan: true \} : \{\}\)/);
    assert.match(server, /\.\.\.\(o\.facesOutsideArea > 0 \? \{ facesOutsideArea: o\.facesOutsideArea \} : \{\}\)/);
  });
});

describe("recognition boundary on screen", () => {
  const hint = read("src/components/ScanAreaHint.tsx");
  const dashboard = read("src/components/CameraDashboard.tsx");
  const editor = read("src/components/GateAreaEditor.tsx");

  it("is drawn for every stream that has an area, as a diagram without a camera picture", () => {
    assert.match(hint, /const area = streamGateArea\(stream\);\s*if \(!area\) return null;/);
    assert.match(hint, /style=\{gateAreaStyle\(area\)\}/);
    assert.doesNotMatch(hint, /<img|camera-streams|apiFetch|fetch\(/);
  });

  it("carries a legend: the real-time area, and whether the door-opening scan is bound to it", () => {
    assert.match(hint, /aria-label="Chú giải"/);
    assert.match(hint, /Vùng quét thời gian thực/);
    assert.match(hint, /const limitsScan = streamScanArea\(stream\) !== null;/);
    assert.match(hint, /Quét cổng \(mở cửa\): cũng chỉ nhận khuôn mặt trong khung này/);
    assert.match(hint, /Quét cổng \(mở cửa\): vẫn nhìn toàn khung hình/);
  });

  it("sits on every server-read stream tile with the last scan's left-out count", () => {
    assert.match(dashboard, /\{!isClientUvc && <ScanAreaHint stream=\{stream\} facesOutside=\{perResult\?\.facesOutsideArea\} \/>\}/);
  });

  it("is switched in the area editor, never on for the whole picture, and read back from the server", () => {
    assert.match(editor, /id="chk-area-limits-scan"/);
    assert.match(editor, /roiLimitsScan: limitsScan && areaBody\.roi !== null/);
    assert.match(editor, /\(returned\.roiLimitsScan === true\) === body\.roiLimitsScan/);
  });
});
