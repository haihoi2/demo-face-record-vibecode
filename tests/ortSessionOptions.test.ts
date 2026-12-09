/**
 * FACE_ORT_ALLOW_SPINNING parsing (src/server/ortSessionOptions.ts). Pure; no models.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { describeOrtSpinning, ortAllowSpinning, ortSessionExtra } from "../src/server/ortSessionOptions";
import { extractWorkerEnv } from "../src/server/faceExtractProtocol";
import { pipelineWorkerEnv } from "../src/server/pipeline/gatePipeline";

describe("FACE_ORT_ALLOW_SPINNING", () => {
  it("leaves the session options untouched when unset or empty", () => {
    for (const env of [{}, { FACE_ORT_ALLOW_SPINNING: "" }, { FACE_ORT_ALLOW_SPINNING: "  " }]) {
      assert.equal(ortAllowSpinning(env), null);
      assert.equal(ortSessionExtra(env), undefined);
      assert.equal(describeOrtSpinning(env), "default");
    }
  });

  it("turns spinning off with 0 and states it on with 1", () => {
    assert.deepEqual(ortSessionExtra({ FACE_ORT_ALLOW_SPINNING: "0" }), { session: { intra_op: { allow_spinning: "0" } } });
    assert.deepEqual(ortSessionExtra({ FACE_ORT_ALLOW_SPINNING: " 1 " }), { session: { intra_op: { allow_spinning: "1" } } });
    assert.equal(describeOrtSpinning({ FACE_ORT_ALLOW_SPINNING: "0" }), "off");
    assert.equal(describeOrtSpinning({ FACE_ORT_ALLOW_SPINNING: "1" }), "on");
  });

  it("ignores anything that is not 0 or 1", () => {
    for (const v of ["false", "off", "2", "-1", "0.0", "no", "true"]) {
      assert.equal(ortSessionExtra({ FACE_ORT_ALLOW_SPINNING: v }), undefined, v);
    }
  });

  it("reaches the pipeline and extract workers through their environment", () => {
    const env = { FACE_ORT_ALLOW_SPINNING: "0", PIPELINE_ORT_THREADS: "4" };
    assert.equal(pipelineWorkerEnv(env, "exit").FACE_ORT_ALLOW_SPINNING, "0");
    assert.equal(extractWorkerEnv(2, env).FACE_ORT_ALLOW_SPINNING, "0");
  });
});
