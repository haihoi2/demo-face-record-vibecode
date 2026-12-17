# Handoff: heap leak of the in-memory access list (#598, 17/12/2026)

## Task and acceptance
Stop the steady heap growth (about 370 MB a day, heap-limit crash on 19/11 after 10.9 days).
Accepted when the in-memory list holds at most 500 rows without pictures or embeddings, stored pictures, SSE and passage pairing are unchanged, and an A/B run shows the heap no longer follows the number of recorded events.

## Cause
`accessLogs` in `server.ts` got every recorded event with its base64 snapshot (about 0.6 MB) and was never trimmed.
Live check, 14/12 07:06Z to 17/12 10:06Z, 13 points: heap minus the summed length of stored snapshots stayed between 27 and 45 MB (last point: heap 1208 MB, snapshots 1176 MB, 2311 rows). Flat at night, growing only with passages.

## Branch, base
`fix/598-recent-log-leak`, base `7705a50`, worktree `/home/dev-admin/build-xcam/wt`.

## Changes
- `src/server/recentAccessLogs.ts` (new): `rememberAccessLog`, `recentAccessLogsFrom`, limit 500.
- `server.ts`: the 3 insert sites and the 2 load sites use the helper; one comment corrected. `server.ts touched: yes` (integrator).
- `tests/recentAccessLogs.test.ts` (new, 5 tests). `tests/pipelineNotify.test.ts`: source pin follows the new call, and the "message only" guard also forbids it.

No API, schema or environment change. Readers (`nearestLegacyEvent`, `recentGrantRowId`) scan at most 500 rows and never read the picture. `/api/system/db-info` now reports at most 500 for `accessLogs`; it was never the database total (loads start at 100).

## Tests (Docker)
- `npm test`: exit 0, 1668 tests, 1658 pass, 0 fail, 10 skipped. Lint exit 0, build exit 0.
- A/B, isolated gateway, real engine, 701 recorded events with pictures each, heap after forced GC:

| rows | before | after |
|---|---|---|
| 100 | 121 MB | 27 MB |
| 300 | 239 MB | 28 MB |
| 500 | 368 MB | 29 MB |
| 700 | 484 MB | 29 MB |
| idle | 488 MB | 23 MB |

Both: 701 rows and 464 MB of pictures in the database, newest picture served with 200, 0 unhandled errors.
- Not covered: camera pipelines and watchers were not running in the A/B. Their insert sites use the same helper.

## Risks and rollback
- A row older than the newest 500 cannot be paired with a pipeline passage; the readers already stopped at 500.
- `mobileNotifications` is also never trimmed, but its rows are small text. Left as is.
- Rollback: previous image, no data change.

## Requested action
Merge and deploy need the owner's explicit yes. After deploy, the `[Memory]` line should stay roughly flat over a working day.
