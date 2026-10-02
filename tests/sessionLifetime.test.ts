/**
 * Rolling operator sessions (src/server/sessionLifetime.ts).
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { LEGACY_SESSION_TTL_MS, renewedExpiry, sessionExpiry, sessionIssuedAt } from "../src/server/sessionLifetime";

const H = 60 * 60 * 1000;
const M = 60 * 1000;
const T0 = 1_790_000_000_000;

describe("rolling sessions", () => {
  it("a new session lasts the idle period", () => {
    assert.equal(sessionExpiry(T0, T0, 4 * H, 24 * H), T0 + 4 * H);
  });

  it("use keeps pushing the expiry, but never past sign-in + max", () => {
    const s = { iat: T0, expiresAt: T0 + 4 * H };
    assert.equal(renewedExpiry(s, T0 + 3 * H, 4 * H, 24 * H, 5 * M), T0 + 7 * H);
    assert.equal(renewedExpiry({ iat: T0, expiresAt: T0 + 22 * H }, T0 + 21 * H, 4 * H, 24 * H, 5 * M), T0 + 24 * H);
    assert.equal(renewedExpiry({ iat: T0, expiresAt: T0 + 24 * H }, T0 + 23 * H, 4 * H, 24 * H, 5 * M), null, "capped: nothing to renew");
  });

  it("does not re-issue on every request", () => {
    const s = { iat: T0, expiresAt: T0 + 4 * H };
    assert.equal(renewedExpiry(s, T0 + 2 * M, 4 * H, 24 * H, 5 * M), null);
    assert.equal(renewedExpiry(s, T0 + 5 * M, 4 * H, 24 * H, 5 * M), T0 + 4 * H + 5 * M);
  });

  it("older cookies (no sign-in time) count from their fixed 8-hour lifetime", () => {
    const s = { expiresAt: T0 + LEGACY_SESSION_TTL_MS };
    assert.equal(sessionIssuedAt(s), T0);
    assert.equal(renewedExpiry(s, T0 + 7 * H, 4 * H, 24 * H, 5 * M), T0 + 11 * H);
  });
});
