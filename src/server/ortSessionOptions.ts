/**
 * ONNX Runtime session settings shared by the face engines.
 *
 * FACE_ORT_ALLOW_SPINNING
 *   `0`  the intra-op threads of every face session sleep between runs instead of busy-waiting
 *        (ORT session config `session.intra_op.allow_spinning`). The gateway keeps several sessions
 *        alive at once (door scans, one pipeline worker per gate); with spinning each pool keeps its
 *        cores busy after a run, so the pools take CPU from each other.
 *   `1`  spinning stays on, stated explicitly.
 *   unset or anything else: ORT's default (spinning on), i.e. the behaviour before this setting.
 *
 * Every worker is spawned with a copy of the process environment, so one value covers the door
 * engine, the extract pool and the pipeline workers. Results do not depend on it; only timing does.
 */
export function ortAllowSpinning(env: NodeJS.ProcessEnv = process.env): "0" | "1" | null {
  const raw = String(env.FACE_ORT_ALLOW_SPINNING ?? "").trim();
  return raw === "0" || raw === "1" ? raw : null;
}

/** The `extra` block for InferenceSession.create, or undefined when the setting is absent/invalid. */
export function ortSessionExtra(env: NodeJS.ProcessEnv = process.env): Record<string, unknown> | undefined {
  const spin = ortAllowSpinning(env);
  return spin === null ? undefined : { session: { intra_op: { allow_spinning: spin } } };
}

/** Short text for the engine-ready log line. */
export function describeOrtSpinning(env: NodeJS.ProcessEnv = process.env): string {
  const spin = ortAllowSpinning(env);
  return spin === null ? "default" : spin === "0" ? "off" : "on";
}
