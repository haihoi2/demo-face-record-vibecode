/**
 * Enrolment diversity policy (src/server/enrolDiversity.ts): the near-identical
 * frame rule and the 3-to-5 templates per camera progress. Pure functions.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { DEFAULT_ENROL_MAX_SIMILARITY, ENROL_TARGET, enrolmentProgress, isTooSimilar, nearestSameCamera } from "../src/server/enrolDiversity.ts";

const cos = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  let d = 0, x = 0, y = 0;
  for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i]; }
  return d / Math.sqrt(x * y);
};
/** 2-d unit vector at a cosine of `c` to [1, 0]. */
const at = (c: number) => [c, Math.sqrt(1 - c * c)];

test("the target is 3 to 5 templates and the similarity limit is 0.95", () => {
  assert.deepEqual({ ...ENROL_TARGET }, { min: 3, max: 5 });
  assert.equal(DEFAULT_ENROL_MAX_SIMILARITY, 0.95);
});

test("nearestSameCamera only looks at templates of the same camera", () => {
  const templates = [
    { streamId: "exit-501", embedding: at(0.99) },
    { streamId: "entry-101", embedding: at(0.80) },
    { streamId: "entry-101", embedding: at(0.60) },
    { streamId: "entry-101" },
  ];
  assert.ok(Math.abs(nearestSameCamera([1, 0], templates, "entry-101", cos) - 0.80) < 1e-9);
  assert.ok(Math.abs(nearestSameCamera([1, 0], templates, "exit-501", cos) - 0.99) < 1e-9);
});

test("nearestSameCamera is -1 with no camera or no template on it, so nothing is refused", () => {
  assert.equal(nearestSameCamera([1, 0], [{ streamId: "a", embedding: [1, 0] }], undefined, cos), -1);
  assert.equal(nearestSameCamera([1, 0], [{ streamId: "a", embedding: [1, 0] }], "b", cos), -1);
  assert.equal(isTooSimilar(-1, DEFAULT_ENROL_MAX_SIMILARITY), false);
});

test("isTooSimilar refuses at the limit and above, and an out-of-range limit switches the rule off", () => {
  assert.equal(isTooSimilar(0.949, 0.95), false);
  assert.equal(isTooSimilar(0.95, 0.95), true);
  assert.equal(isTooSimilar(0.999, 0.95), true);
  for (const off of [undefined, 0, 1, -1, 2, Number.NaN]) assert.equal(isTooSimilar(0.999, off), false);
});

test("enrolmentProgress counts operator-made templates of that camera only", () => {
  const templates = [
    { streamId: "entry-101", source: "enrollment" },
    { streamId: "entry-101", source: "merge" },
    { streamId: "entry-101", source: "adaptation" },
    { streamId: "exit-501", source: "enrollment" },
    { source: "enrollment" },
  ];
  assert.deepEqual(enrolmentProgress(templates, "entry-101"), { streamId: "entry-101", enrolled: 2, min: 3, max: 5, missing: 1, complete: false });
  assert.deepEqual(enrolmentProgress(templates, "exit-501"), { streamId: "exit-501", enrolled: 1, min: 3, max: 5, missing: 2, complete: false });
  assert.equal(enrolmentProgress([...templates, { streamId: "entry-101", source: "enrollment" }], "entry-101").complete, true);
  assert.equal(enrolmentProgress([], "entry-101").missing, 3);
});
