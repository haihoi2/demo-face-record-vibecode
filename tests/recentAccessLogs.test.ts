/** The in-memory recent access list stays small (Taiga #598: heap-limit crash after 11 days). */
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { RECENT_ACCESS_LOG_MAX, recentAccessLogsFrom, rememberAccessLog } from "../src/server/recentAccessLogs";
import { recentGrantRowId } from "../src/server/pipelineNotify";

const PHOTO = "data:image/jpeg;base64," + "A".repeat(600_000);
const row = (i: number, extra: Record<string, unknown> = {}) => ({
  id: `LOG-${i}`, timestamp: new Date(1_800_000_000_000 + i * 1000).toISOString(), status: "GRANTED",
  employeeId: `E${i}`, photoSnapshot: PHOTO, faceEmbedding: [0.1, 0.2], ...extra,
});

describe("recent access logs in memory (#598)", () => {
  it("keeps the newest rows first and never more than the limit", () => {
    const recent: ReturnType<typeof row>[] = [];
    for (let i = 0; i < RECENT_ACCESS_LOG_MAX + 250; i++) rememberAccessLog(recent, row(i));
    assert.equal(recent.length, RECENT_ACCESS_LOG_MAX);
    assert.equal(recent[0].id, `LOG-${RECENT_ACCESS_LOG_MAX + 249}`);
    assert.equal(recent.at(-1)!.id, "LOG-250");
  });

  it("holds no picture and no embedding, and leaves the caller's row intact", () => {
    const recent: ReturnType<typeof row>[] = [];
    const log = row(1);
    rememberAccessLog(recent, log);
    assert.equal(recent[0].photoSnapshot, "");
    assert.equal("faceEmbedding" in recent[0], false);
    assert.equal(log.photoSnapshot, PHOTO, "the row written to the database and SSE keeps its picture");
    assert.deepEqual(log.faceEmbedding, [0.1, 0.2]);
  });

  it("a reload from the store is bounded and light too, and does not alter the stored rows", () => {
    const stored = Array.from({ length: 700 }, (_, i) => row(700 - i));
    const recent = recentAccessLogsFrom(stored);
    assert.equal(recent.length, RECENT_ACCESS_LOG_MAX);
    assert.ok(recent.every((r) => r.photoSnapshot === "" && !("faceEmbedding" in r)));
    assert.equal(stored.length, 700);
    assert.equal(stored[0].photoSnapshot, PHOTO);
  });

  it("the duplicate-attendance check still finds a grant in the bounded list", () => {
    const recent: ReturnType<typeof row>[] = [];
    for (let i = 0; i < 600; i++) rememberAccessLog(recent, row(i));
    const since = Date.parse(row(590).timestamp);
    assert.equal(recentGrantRowId(recent, "exit", "E595", since, () => "exit"), "LOG-595");
    assert.equal(recentGrantRowId(recent, "exit", "E580", since, () => "exit"), null);
  });

  it("server.ts adds rows only through the bounded helper, and its readers look no further than the limit", () => {
    const server = readFileSync("server.ts", "utf8");
    assert.doesNotMatch(server, /\baccessLogs\.(unshift|push|splice)\(/);
    assert.equal((server.match(/rememberAccessLog\(accessLogs, /g) || []).length, 3);
    for (const m of server.matchAll(/\baccessLogs = (.+);/g)) assert.match(m[1], /^(\[\]|recentAccessLogsFrom\(.*\))$/);
    const scan = /i < accessLogs\.length && i < (\d+)/.exec(server);
    assert.ok(scan && Number(scan[1]) <= RECENT_ACCESS_LOG_MAX);
  });
});
