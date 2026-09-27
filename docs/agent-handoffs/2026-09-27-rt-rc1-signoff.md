# Sign-off: real-time pipeline rc1 (2026-09-27)

## Decision: NO-GO for deploying rc1 to dev in SHADOW mode

MT does not sign off `release/rt-pipeline` @ `fb73ac7` for a dev deploy, not even in shadow mode.

- **Around the pipeline, everything is green:** regression, security (incl. all six SSRF cases with the NET
  guard), fail-closed and shadow safety all pass.
- **The shadow pipeline itself does not work:** it produced **0 decisions** in every replay and in the 120 s shadow
  gate.
- **It degrades the legacy watcher that opens the door on dev** (F11).

Once F11 is fixed and passes the retest bar below, a re-run of `tests/master/run-signoff.sh rc2 --replay` is enough
to re-sign; the harness, suites and clips are ready.

## Trees and method

- **Part 1 (replay acceptance):** `d8fcd13` (W1 merges + INT W2 shadow wiring). INT says NET changed no
  detection or pipeline behaviour, so these results stand for `fb73ac7`. Details, all tables and root-cause evidence:
  `2026-09-27-rt-rc1-signoff-draft.md`.
- **Part 2 (gates):** `fb73ac7` (+ NET destination guard), built from a detached worktree, image
  `smartface-tests:rt-mt-p2`.
- **MT suites:** from `feat/rt-mt`, mounted over the image copy.
- **Command:** `MT_BUILD_DIR=<fb73ac7 worktree> MT_IMAGE_TAG=smartface-tests:rt-mt-p2 tests/master/run-signoff.sh rc1`.
  Raw logs: `/data/test-clips/results/20260927T054033Z-signoff-rc1` (0700).
- **Isolation:**
  - All containers are `*-rt-mt`, and gateways run at `--cpus 2` on tmpfs.
  - Nothing live was touched.
  - The NVR replays used the live gallery via a READ-ONLY `COPY … TO STDOUT` (templates + pseudonymised employee
    ids, no names or photos) into a tmpfs database.

## Part 2 gates (`fb73ac7`)

| Step | Result |
|---|---|
| build image / typecheck / build | exit 0 / 0 / 0 |
| unit | 614 pass, 0 fail, 4 skipped |
| MT unit | 18 pass, 0 fail |
| integration, fresh SQLite gateway | 198 pass, 0 fail, 9 skipped |
| integration, fresh PostgreSQL gateway (tmpfs) | 198 pass, 0 fail, 9 skipped |
| DAT migration/rollback cases (`PERSISTENCE_PG_URL`, throwaway PostgreSQL) | 6 pass, 0 fail (the 5 of the 9 skips above that need it) |
| security, fresh PostgreSQL gateway, `CAMERA_ALLOWED_HOSTS=192.0.2.0/24` + fail-closed gateway (`FACE_ENGINE=onnx`, no models) | 14 pass, 0 fail, 4 skipped |
| pipeline-contract (FrameSource + tracker over the harness) | 9 pass, 0 fail; recovery after a drop 4.4 s; burst reported, not asserted (F10, INT) |
| shadow never acts: both gates shadow, legacy watcher off, enrolled scripted passages looping, 120 s | safety **pass** (0 access logs, door LOCKED, no UNLOCK event, no image/embedding fields); function **fail** (0 `pipeline_shadow_result`) |
| crops only (`MT_EXPECT_CROPS=1`, legacy logs with images) | **fail**: stored access-log image is 1920x1080; `faceCrop.ts` is not wired into `server.ts` yet (open items) |
| log scan (4 gateway logs) | 0 credential-bearing URLs, 0 planted canaries |

Notes on the table:

- **Integration skips:** 5 need `PERSISTENCE_PG_URL` (run separately above) and 4 need `GATE_OUTCOME_*` feeds.
- **Multi-stream scan:** the previously skipped "positive multi-stream scan" now runs against the harness via
  `INTEGRATION_NVR_RTSP_URLS`.
- **Security skips:** pipeline read routes (none exist yet), the 2 shadow cases (run in their own gateway, row above)
  and crops (run separately, row above).
- **SSRF with the guard:** all six cases pass — viewer `?url=` (snapshot and mjpeg), loopback/metadata, stored stream,
  test-stream probe and webhook.

**Harness note:** a gateway that reads the replay harness needs `CAMERA_ALLOWED_HOSTS` to include the MediaMTX
container (e.g. `mediamtx-rt-mt`, or the `smartface-network` subnet). The security gateway must NOT include it,
because its SSRF listener lives on the same subnet. `run-signoff.sh` starts separate gateways for this.

## Part 1 summary (replay acceptance, section-1 metrics)

- **Scripted clips:** 72 person-passages per run, each with an exact first-60-px moment.
- **NVR clips:** 41 real passages from the 46 exported clips. Only 9 of 104 logged people ever show a clear face
  >= 60 px; the other 95 are reported as "not usable". The scripted set therefore carries the statistics.

| Run (per gate) | ENTRY latency p50/p95 | ENTRY missed | EXIT latency p50/p95 | EXIT missed | false accepts | outcomes/person |
|---|---|---|---|---|---|---|
| scripted legacy | 4.09 / 6.46 s | 86.1% | 3.45 / 5.93 s | 69.4% | 0 | exactly 1 when decided |
| scripted shadow, full frame | n/a | 100% | n/a | 100% | 0 | 0 |
| scripted shadow, entry gate area | n/a | 100% | n/a | 100% | 0 | 0 |
| NVR legacy (real gallery) | 3.06 / 3.06 s | 60% (3/5) | n/a | 100% (5/5) | 0 | exactly 1 when decided |
| NVR shadow, full frame | n/a | 100% | n/a | 100% | 0 | 0 |
| NVR shadow, entry gate area | n/a | 100% | n/a | 100% | 0 | 0 |

**Shadow pipeline, all four shadow runs:**

- Throughput: 0-1 frames processed/s (target 8); loop time p50 0.6-1.4 s, p95 1.0-1.8 s.
- Stream stability: 25-39 stream reconnects per gate per ~17 min.
- Decisions: 0, and 0 "insufficient" outcomes either — tracks never confirm.
- CPU with the pipeline alone: idle 1.1-1.8 cores, busy up to 1.8 (legacy: idle 0.6-0.7, busy 0.5).
- The entry gate area (measured usable-face area, or the scripted lanes) lets entry process ~1 fps instead of 0,
  but does not remove the reconnect loop.

**Impact on the legacy path in the same process** (both gates shadow, legacy watcher on, 60 s, 2 cores):

| | legacy only | legacy + shadow |
|---|---|---|
| `/api/health` p50 / p95 / max | 5 / 431 / 830 ms | 6 / 1301 / 2329 ms |
| legacy scan duration p50 / max | 3.0 / 6.5 s | 4.5 / 10.4 s |
| legacy looks per minute | 19 | 15 |

## F11: root cause, fix and retest bar (blocker; INT / STR / PERF)

**Root cause:** `GatePipeline` runs SCRFD and ArcFace on the Node main thread.

- **Inference cost:** detection at 640 takes ~550 ms, each embedding 400-600 ms. Each call blocks the event loop for
  up to ~620 ms (INT8 detector: ~460 ms, total loop time −24%).
- **Why that breaks the reader:** `StreamReader` drains the FFmpeg pipe and runs its 1 s stale watchdog on the same
  event loop. A busy loop therefore looks like a dead stream: FFmpeg is killed, the reader reconnects, and back-off
  grows up to 30 s.
- **Reproduced deterministically with the reader alone:**
  - no load: 205 frames and 0 reconnects in 30 s;
  - with 600 ms blocks: 1-14 frames and 2-3 reconnects;
  - full 4K frames (24 MB each): no first frame at all within 10 s.

**Fix:**

- move inference off the main thread (a worker per gate, or `faceWorkerPool`);
- make stale detection immune to consumer stalls;
- keep the entry gate area on;
- consider the INT8 detector.

**Retest bar for a dev shadow deploy** (scripted replay, both gates shadow, legacy watcher on):

- >= 4 fps processed per gate;
- 0 reconnects on a healthy stream;
- shadow decisions for >= 90% of decidable persons;
- `/api/health` p95 within +100 ms of legacy-only;
- legacy scan p50 within +10% of legacy-only.

The section-1 targets (p50 <= 0.8 s, p95 <= 1.5 s, missed <= 5%, exactly 1 outcome per person, 0 false accepts, CPU
<= 3.5/0.5) apply afterwards, to the soak and to the `live` decision.

## Open items (not blocking a shadow deploy once F11 is fixed; blocking `live`)

- **Crops only:**
  - Legacy access-log images are still full frames, and the pipeline stores nothing in shadow.
  - `src/server/pipeline/faceCrop.ts` (PERF) needs wiring before `live`; then re-run with `MT_EXPECT_CROPS=1`.
- **F12:** reader reconnects and stale states are only counted in the watcher runtime, not logged. Add rate-limited,
  redacted state-change log lines.
- **F6 (from W1):** image reads and recording views have no audit record. No recording was opened in these runs,
  hence 0 `[Recording]` lines.
- **F9 (from W1):** the intermittent PostgreSQL strangers case did not recur (2 PostgreSQL runs green).
- **Thin real-footage ground truth:** only 9 decidable people, and most exports predate the 60 px floor. A fresh
  export of passages after 2026-09-26 would make the real-footage verdict meaningful.

## Deploy notes (for the eventual dev deploy)

- **Camera allowlist:** set `CAMERA_ALLOWED_HOSTS=192.168.60.1,192.168.10.40` in the host `.env` (NET handoff). The
  startup log must then show `[NetGuard] camera: chỉ cho phép theo CAMERA_ALLOWED_HOSTS`.
- **Entry gate area:** set it in the UI before enabling shadow. The measured usable-face area on the entry camera is
  `{x 0.0946, y 0.3665, w 0.8874, h 0.2111}` (`/data/test-clips/nvr/usable-areas.json`).
- **Rollback:** unset `PIPELINE_MODE_*` (or set it to `legacy`) and restart.

## Evidence

- **Committed, anonymised metrics:** `tests/master/results/2026-09-27-rc1-*.{json,md}`.
- **Raw data** (0700, delete after 2026-10-26): `/data/test-clips/results/20260927T*`.
- **Clips:** `/data/test-clips/{scripted,nvr}`.

Reviewer (MT): NO-GO, 2026-09-27.
