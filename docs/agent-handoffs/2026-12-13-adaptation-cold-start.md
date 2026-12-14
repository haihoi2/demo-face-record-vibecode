# Handoff: camera adaptation cold start (enrol at one camera, check at others)

## Task and acceptance criteria

Add an optional cold-start tier to the camera adaptation policy so a camera where an employee has
few templates can learn from door grants at the single-frame threshold. Accepted when: off by
default with unchanged behaviour; on, it only applies while the employee has fewer than N templates
on that camera; margin never below 0.15; unit tests; Docker gates pass.

## Branch and commits

- Branch `feat/adaptation-cold-start`, worktree `/home/dev-admin/build-xcam/wt`, base `155d4b6`.
- NOT deployed. Live `.env` unchanged.

## Files changed

- `src/server/galleryAdaptation.ts`: `ColdStartPolicy`, `adaptationTier`, `tier` on each plan item.
- `server.ts` (`runCameraAdaptation` only): policy read from env; log line marks cold-tier templates.
- `.env.example`: `FACE_ADAPT_COLD_BELOW_TEMPLATES`, `FACE_ADAPT_COLD_MIN_COSINE_ABOVE`, `FACE_ADAPT_COLD_MIN_MARGIN`.
- `tests/galleryAdaptation.test.ts` (7 new tests), `tests/shadowResults.test.ts` (source pin follows the renamed constant).
- API and schema: none. Environment: three optional variables, all empty means off.
- `server.ts touched: yes` (integrator).

## Evidence: offline replay 2026-12-13 (read-only, aggregates only)

Gallery limited to k templates per person from camera A; faces stored for camera B (30/11 to 13/12)
replayed in time order; single-frame grant 0.55 with margin 0.08. Share of labelled faces granted right:

| Enrol at | k | no learning | current gate 0.65 | cold 0.60 / margin 0.20 | cold 0.55 / margin 0.15 |
|---|---|---|---|---|---|
| entry, check exit | 1 | 7.9% | 11.4% | 16.1% | 33.2% |
| entry, check exit | 3 | 11.4% | 14.9% | 22.9% | 57.6% |
| entry, check exit | 5 | 17.1% | 21.6% | 29.1% | 60.4% |
| exit, check entry | 1 | 14.2% | 19.4% | 36.0% | 44.1% |
| exit, check entry | 3 | 36.3% | 47.1% | 60.8% | 64.9% |
| exit, check entry | 5 | 47.1% | 57.5% | 69.8% | 69.1% |

Wrong identities among labelled faces: 0 in every run. Templates learned from labelled faces for the
wrong person: 0 in every run. Templates learned from unlabelled faces: up to 177 per run, of which 1 to 9
are not confirmed by the live gallery at 0.55. A rule needing two scans within 60 s added almost nothing.

Limits: labelled faces are those the live system already recognised (optimistic); there is no labelled
stranger set; two cameras only; the replay grants per frame, the live door also fuses frames.

## Tests

`docker build --target tester` from the worktree, then `npm test` (1650 tests, 1640 pass, 0 fail,
10 skipped), `npm run lint` (exit 0), `npm run build` (exit 0). Containers ran with `--network none`.
Not run: integration tests against a database.

## Dev run 2026-12-14 (isolated gateway, internal network, tmpfs database)

Image built from this branch; employees (no photos), templates and the last 24 h of recognised faces
(about 480, no crops) copied read-only from live; `FACE_ACCEPT_SINGLE=0.55` as live; one adaptation run.

| Gallery | Switch | New templates | Cold tier | People | Lowest score learned |
|---|---|---|---|---|---|
| exit templates removed | off | 77 | 0 | 32 | 0.650 |
| exit templates removed | on (3 / 0 / 0.15) | 121 | 50 | 40 | 0.552 |
| as live | off | 0 | 0 | 0 | n/a |
| as live | on (3 / 0 / 0.15) | 3 | 3 | 3 | 0.565 |

Every new template belongs to the employee of its source face; 0 refused by the cross-employee check;
0 job errors. Limit: the stored score of each face was computed live against the full gallery, so the
"removed" rows prove the wiring and the limits, not real cross-camera scores (the replay above does).
Trap found: without an AI config row the gateway default is 0.72, not 0.55; set `FACE_ACCEPT_SINGLE`
in any test replica.

## Risks, rollback, open questions

- A cold-tier template is permanent until an operator deletes it; a wrong one would reinforce a wrong
  grant. Mitigations kept: margin 0.15, quality 0.35, one per event, novelty, cross-employee check,
  limited to the first N templates of that camera.
- Cold-tier templates are stored with source `adaptation` like the others; only the log line tells
  them apart. A stored marker needs a `src/types.ts` / `db.ts` change (not in this task).
- Rollback: empty the three variables and restart, or deploy the previous image. Templates already
  added stay until deleted (listable by source `adaptation` and `capturedAt`).
- Open: owner choice of values (proposed 3 / 0 / 0.15); dev run before any deploy; labelled stranger set.
- Requested integration action: review; deploy only on the owner's explicit approval.
