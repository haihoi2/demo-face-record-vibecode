/**
 * Enrolment diversity (plan of 2026-12-13, step 1). POLICY only, pure functions.
 *
 * Replay on this site: an employee with ONE template on a camera is granted
 * on another camera for 8-14% of faces, with THREE different templates for
 * 11-36%, and the cold-start adaptation tier only pays off from three
 * (58-65%). "Different" is the point: frames grabbed 400 ms apart from a
 * person standing still are almost the same vector and count as one. So an
 * enrolment capture (a) refuses a frame that is nearly identical to a template
 * the employee already has on that camera and (b) reports progress towards
 * 3 to 5 operator-made templates per camera.
 */

/** Operator-made templates per employee per camera: fewer than `min` is under-enrolled, `max` is enough. */
export const ENROL_TARGET: Readonly<{ min: number; max: number }> = Object.freeze({ min: 3, max: 5 });

/** A frame at or above this cosine to a same-camera template adds nothing (same value as the adaptation novelty rule). */
export const DEFAULT_ENROL_MAX_SIMILARITY = 0.95;

export interface CameraTemplateLike {
  streamId?: string | null;
  source?: string | null;
  embedding?: ArrayLike<number>;
}

/** Highest cosine between `embedding` and the employee's templates of `streamId`; -1 when there is none to compare. */
export function nearestSameCamera(
  embedding: ArrayLike<number>,
  templates: readonly CameraTemplateLike[],
  streamId: string | undefined,
  cosine: (a: ArrayLike<number>, b: ArrayLike<number>) => number,
): number {
  if (!streamId) return -1;
  let best = -1;
  for (const t of templates) {
    if (t.streamId !== streamId || !t.embedding?.length) continue;
    const c = cosine(embedding, t.embedding);
    if (c > best) best = c;
  }
  return best;
}

/** Whether a frame is too close to what the camera already has. `maxSimilarity` outside (0, 1) disables the rule. */
export function isTooSimilar(nearest: number, maxSimilarity: number | undefined): boolean {
  if (maxSimilarity === undefined || !(maxSimilarity > 0) || !(maxSimilarity < 1)) return false;
  return nearest >= maxSimilarity;
}

/** Operator-made (not "adaptation") templates of one camera, against the target. */
export function enrolmentProgress(
  templates: readonly CameraTemplateLike[],
  streamId: string,
  target: { min: number; max: number } = ENROL_TARGET,
): { streamId: string; enrolled: number; min: number; max: number; missing: number; complete: boolean } {
  const enrolled = templates.filter((t) => t.streamId === streamId && t.source !== "adaptation").length;
  return { streamId, enrolled, min: target.min, max: target.max, missing: Math.max(0, target.min - enrolled), complete: enrolled >= target.min };
}
