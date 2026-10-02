/**
 * Rolling operator sessions (owner 2026-10-02: "session time 4 hour, no need to
 * login frequently"). A session stays valid while it is used: each request
 * pushes its expiry to now + idle, but never past sign-in + max. Unused for
 * `idle`, it ends; and it always ends `max` after sign-in, so a forgotten
 * browser does not stay signed in indefinitely.
 */
export interface SessionTimes {
  /** Signed expiry, ms since epoch. */
  expiresAt: number;
  /** Sign-in time, ms since epoch; absent on cookies issued before rolling sessions. */
  iat?: number;
}

/** Fixed lifetime of cookies issued before rolling sessions (their sign-in time is derived from it). */
export const LEGACY_SESSION_TTL_MS = 8 * 60 * 60 * 1000;

export function sessionIssuedAt(s: SessionTimes): number {
  return typeof s.iat === "number" && Number.isFinite(s.iat) ? s.iat : s.expiresAt - LEGACY_SESSION_TTL_MS;
}

/** Expiry of a session (re)issued at `nowMs`. */
export function sessionExpiry(nowMs: number, issuedAtMs: number, idleMs: number, maxMs: number): number {
  return Math.min(nowMs + idleMs, issuedAtMs + maxMs);
}

/**
 * The renewed expiry for a valid session used at `nowMs`, or null when renewing
 * would move it by less than `stepMs` (no new cookie on every request).
 */
export function renewedExpiry(s: SessionTimes, nowMs: number, idleMs: number, maxMs: number, stepMs: number): number | null {
  const next = sessionExpiry(nowMs, sessionIssuedAt(s), idleMs, maxMs);
  return next - s.expiresAt >= stepMs ? next : null;
}
