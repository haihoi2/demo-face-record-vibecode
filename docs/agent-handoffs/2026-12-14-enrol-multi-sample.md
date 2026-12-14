# Handoff: enrolment asks for 3 to 5 different templates per camera

## Task and acceptance criteria

Step 1 of the 2026-12-13 plan (enrol at one camera, check at others). The enrolment capture takes 5
frames one second apart by default, the server refuses a frame nearly identical to a template the
employee already has on that camera, and the screen shows progress towards 3 to 5 operator-made
templates per camera. Accepted when unit tests and the Docker gates pass.

## Branch and commits

- Branch `feat/enrol-multi-sample`, worktree `/home/dev-admin/build-xcam/wt`, base `fb52b62`. NOT deployed.

## Files changed

- `src/server/enrolDiversity.ts` (new): `ENROL_TARGET` 3 to 5, `DEFAULT_ENROL_MAX_SIMILARITY` 0.95,
  `nearestSameCamera`, `isTooSimilar`, `enrolmentProgress`.
- `server.ts`: `enrollTemplateFromImage` takes `maxSimilarity` (set only by the live-capture route);
  capture response adds `enrolment` and, on a refused frame, `similarity` / `maxSimilarity`;
  `GET /api/employees/:id/templates` adds `enrolTarget`.
- `src/components/EmployeeRegistration.tsx`: default 5 frames, 1000 ms apart (was 3 and 400 ms), guidance
  to turn the head a little, progress line after a capture, label for `too-similar`.
- `src/utils/templateReject.ts`: text for `too-similar`.
- `.env.example`, `docker-compose.yml`: `FACE_ENROLL_MAX_SIMILARITY` (blank = 0.95; 1 = off).
- `tests/enrolDiversity.test.ts` (5 tests).
- API: additive fields only; new rejection reason `too-similar` on the capture route. Schema: none.
- `server.ts touched: yes` (integrator).

## Why

Replay 2026-12-13: with 1 template on camera A, 8 to 14% of camera B faces are granted and about half
the people are never granted in 14 days; with 3 different templates 11 to 36% without learning and 58 to
65% with the cold-start tier. Live today: on exit-501, 34 of 66 people have 0 or 1 operator-made template.
Frames 400 ms apart of a person standing still are close to one vector, hence the spacing and the rule.

## Tests

- `docker build --target tester` from the worktree; `npm test` 1655 tests, 1645 pass, 0 fail, 10 skipped;
  `npm run lint` exit 0; `npm run build` exit 0. Containers ran with `--network none`.
- Dev run on an isolated gateway (internal network, tmpfs database, replayed exit clip, synthetic
  employee): 8 captures of 5 frames at 1000 ms, all HTTP 200, 22 templates saved in total, rejections
  `no-face`, `low-quality`, `not-frontal` reported per frame, `enrolment` went 0, 2, 4, 8 then complete,
  `GET templates` returned `enrolTarget {min 3, max 5}`. A capture took 14 to 27 s on 2.5 CPUs.
- Not covered end to end: the `too-similar` refusal (the clip shows people walking, so no two frames were
  close enough); it is covered by unit tests only. The 0.95 limit is the adaptation novelty value, not a
  value measured on standing-still enrolment frames: no such pairs are stored (closest stored pairs of
  one person are 11 s apart, median cosine 0.56).

## Risks, rollback, open questions

- If people standing still give frames above 0.95, an operator sees `too-similar` and must capture again;
  `FACE_ENROLL_MAX_SIMILARITY=1` switches the rule off without a rebuild.
- A capture now lasts about 2.4 s longer (5 frames, 1 s apart).
- The target is advice on the screen; nothing blocks an employee with fewer than 3 templates.
- Rollback: previous image; no data change to undo.
- Requested integration action: review; deploy only on the owner's explicit approval.
