# Sign-off: real-time pipeline rc2 retest (2026-09-27)

## Decisions (dev deploy in SHADOW mode)

| Option | MT bar | MT recommendation |
|---|---|---|
| (i) both gates shadow | Fails the throughput and coverage items at 4 cores. Fails `/api/health` (+240 ms). Uncapped, it pushes host load past 7 within a minute on an empty scene | **NO-GO** |
| (ii) EXIT-only shadow | Passes every door-path protection item (health +50 ms, legacy scans −2% / +1%, 0 reconnects). Fails throughput (0.8 fps with faces in view) and coverage (30% of persons decided) | **NO-GO against the full bar. CONDITIONAL GO if the owner accepts a stability-only soak** (conditions below). It cannot produce acceptance evidence for `live` |

The rc1 blocker F11 is fixed:
- 0 reader reconnects during playback in every run;
- the event loop stays responsive;
- legacy scan times are unchanged at 4 cores.

What remains is **throughput**:
- With faces in view the worker does detection plus one FP32 ArcFace per face in a single niced thread (400–600 ms each), so it processes about 1 frame/s.
- Most passages end before a track has 2 usable embeddings.
- The entry gate area remains detection-limited (P1): faces arrive at ~11–18 px at the 640 input.

## Tree and method

- **Tree under test:** `release/rt-pipeline` @ `29835c0` (PIPE: a worker per gate, a lag-proof stale watchdog, F12 logs, niced workers).
  - Test image `smartface-tests:rt-mt-rc2`: INT's `rt-int` tester stage (identical `package-lock.json`, sha256 `7767fafc…`) with the 29835c0 tree copied over and `npm run build`.
  - Its source checksums match the tree.
  - typecheck 0, unit 649 pass / 0 fail / 4 skipped (same as PIPE).
  - `dist/pipelineWorker.cjs` is present.
- **MT tools:** `feat/rt-mt` (this commit).
- **Models:** `/data/models` read-only as `FACE_MODEL_DIR`.
  - The legacy engine uses the FP32 `det_10g.onnx` / `w600k_r50.onnx`, byte-identical to the default models.
  - The pipeline workers pick `det_10g_int8.onnx` through `PIPELINE_DETECTOR_VARIANT=int8` (sha256 matches `det_10g_int8.onnx.sha256`).
- **Replay:** the scripted set, both gates, legacy watcher **ON** (gap 3 s, 1 frame), `CAMERA_ALLOWED_HOSTS=mediamtx-rt-mt`.
  - Phases: off 45 s, idle 90 s, then the passage sequence.
  - Samplers: gateway CPU (~2 s), `/api/health` every 250 ms, host load average.
  - Shadow decisions come from `pipeline_shadow_result`. Legacy decisions come from access logs, in the same run.
  - Entry gate area as before: `{x 0.24, y 0.30, w 0.54, h 0.20}` = 2074x432 px.
- **Ground-truth correction (MT defect):** the scripted exit sequence played for 950 s, not 1000 s.
  - When I assembled it on 2026-09-26, the last render (`exit-ABC-o3`) was still being written, and concat dropped the last two slots.
  - Earlier passages were correctly timed; only the final 3-person exit passage never played.
  - All rc2 runs are scored against the as-played truth (exit 33 persons, entry 36), offline from the saved logs and SSE.
  - The earlier scripted exit numbers (W1 v2, rc1) carry the same −3 persons. They inflate exit missed% by ~8 points in every run alike, so comparisons were not affected.
  - The file is re-assembled (both sequences now 1000 s), and the assembler now verifies frame counts.
- **Host:** 8 cores shared with other stacks. Host load average was 2.7–4.8 at the start of each run; the table gives the load during each run.

## The bar

"Same budget" baseline:
- 4-core runs: L4 (legacy only, 4 cores): `/api/health` p95 352 ms; legacy scan p50 ENTRY 4.98 s / EXIT 2.97 s.
- Uncapped: LU: 361 ms, 4.96 / 2.97 s.

| Bar item | A1: 4 cores, both, INT8, 1 ORT thread | A2: 4 cores, both, INT8, 2 threads | B: uncapped, both, INT8, 1 thread | C: 4 cores, EXIT only, INT8, 1 thread |
|---|---|---|---|---|
| ≥ 4 frames/s processed per gate | **fail**: ENTRY 0.9 / EXIT 0.8 (in view 1.17 / 0.92) | **fail**: 0.9 / 0.8 (in view 1.06 / 0.85) | not measured (aborted in idle) | **fail**: EXIT 0.9 (in view 0.82) |
| 0 reconnects on a healthy stream | **pass**: 0 / 0 during playback | **pass**: 0 / 0 | 0 / 0 in the 90 s it ran | **pass**: 0 |
| shadow decisions ≥ 90% of persons with a usable face | **fail**: ENTRY 2/36 (5.6%), EXIT 3/33 (9.1%) | **fail**: 1/36 (2.8%), 0/33 | n/a | **fail**: EXIT 10/33 (30.3%) |
| `/api/health` p95 within +100 ms (same budget) | **fail**: 592 ms (+240) | **fail**: 655 ms (+303) | idle p95 295 ms (LU idle 400) | **pass**: 402 ms (+50) |
| legacy scan p50 within +10% (same budget) | **pass**: 5.08 s (+2%) / 2.90 s (−2%) | **pass**: 5.00 (+0%) / 2.94 (−1%) | n/a | **pass**: 5.07 (+2%) / 2.93 (−1%) |
| host load average during the run (mean / max) | 9.0 / 12.5 | 10.9 / 14.7 | **7.63 after ~1 min: aborted per the rule** | 5.7 / 9.3 |

"Reconnects during playback" counts from 20 s after playback starts until the clip ends. The only reconnects in any run came from the harness: the idle→busy publisher swap, and 404s after the end of file.

**B (uncapped) in numbers:**
- It ran 90 s of the idle phase: empty scene, both gates shadow, legacy watcher on.
- The gateway took **3.2 cores on average (max 4.4)** with no face in view.
- Host load rose from 2.7 to 7.63; the run aborted by rule.
- Without a CPU limit the live container would take the same on the shared dev host.

## Section-1 metrics per gate

| Run | Gate | Decider | Persons | Decided (outcomes/person) | Latency first ≥ 60 px → decision p50 / p95 | False accepts | False rejects | Phantom | Duplicates |
|---|---|---|---|---|---|---|---|---|---|
| L4 legacy, 4 cores | ENTRY | legacy | 36 | 6 (0.17) | 3.86 / 4.26 s | 0 | 1 | 0 | 0 |
| L4 legacy, 4 cores | EXIT | legacy | 33 | 13 (0.39) | 2.42 / 4.03 s | 0 | 2 | 0 | 0 |
| LU legacy, uncapped | ENTRY | legacy | 36 | 4 (0.11) | 2.76 / 4.31 s | 0 | 1 | 0 | 0 |
| LU legacy, uncapped | EXIT | legacy | 33 | 13 (0.39) | 2.65 / 4.07 s | 0 | 2 | 0 | 0 |
| A1 | ENTRY | shadow | 36 | 2 (0.06) | 3.72 / 5.60 s | 0 | 0 | 0 | 0 |
| A1 | EXIT | shadow | 33 | 3 (0.09) | 3.88 / 4.67 s | 0 | 0 | 0 | 0 |
| A1 (same run) | ENTRY / EXIT | legacy | 36 / 33 | 2 / 11 | 5.74 / 7.17 s; 3.67 / 4.68 s | 0 | 0 / 1 | 0 | 0 |
| A2 | ENTRY | shadow | 36 | 1 (0.03) | 5.12 s | 0 | 0 | 0 | 0 |
| A2 | EXIT | shadow | 33 | 0 | n/a | 0 | 0 | 0 | 0 |
| A2 (same run) | ENTRY / EXIT | legacy | 36 / 33 | 1 / 14 | 7.13 s; 4.09 / 5.92 s | 0 | 1 / 2 | 0 | 0 |
| C | EXIT | shadow | 33 | 10 (0.30) | 2.89 / 4.76 s (employees p50 2.36 s, strangers 4.41 s) | 0 | 0 | 0 | 0 |
| C (same run) | ENTRY / EXIT | legacy | 36 / 33 | 2 / 13 | 2.80 / 4.09 s; 2.66 / 4.31 s | 0 | 0 / 2 | 0 | 0 |

Every decision was exactly one outcome per person: 0 duplicates and 0 phantoms, for shadow and legacy alike. There were 0 false accepts anywhere.

## Shadow pipeline internals

| Run | Gate | frames/s processed (busy / face in view) | reader fps | employee / stranger / insufficient | embeddings per decision | loop p50 / p95 | reconnects (playback) | CPU idle / busy (gateway, cores) |
|---|---|---|---|---|---|---|---|---|
| A1 | ENTRY | 0.9 / 1.17 | 7.5 | 0 / 2 / 1 | 2 | 471 / 1187 ms | 0 | 3.17 / 3.39 (cap 4) |
| A1 | EXIT | 0.8 / 0.92 | 7.1 | 2 / 1 / 5 | 2 | 528 / 1801 ms | 0 | |
| A2 | ENTRY | 0.9 / 1.06 | 7.5 | 0 / 1 / 2 | 3 | 444 / 1567 ms | 0 | 3.25 / 3.59 (cap 4) |
| A2 | EXIT | 0.8 / 0.85 | 7.1 | 0 / 0 / 2 | n/a | 498 / 1952 ms | 0 | |
| C | EXIT | 0.9 / 0.82 | 7.3 | 6 / 4 / 0 | 2 | 345 / 1066 ms | 0 | 1.71 / 1.83 |
| L4 / LU (legacy only) | — | — | — | — | — | — | — | 0.51 / 0.57; 0.55 / 0.47 |

Gateway-log pipeline issues:
- **Only harness-caused lines:** start-up size probes, `stream lost (ffmpeg exited (code 0))` at the publisher swap, and `stream failed … 404 not found` after end of file.
- **No worker restarts, no loop errors.**
- **Credentials:** 0 credential-bearing URLs.
- **Stats lines (A1, final):** EXIT processed 876, skipped-still 3028, dropped-busy 4207; ENTRY processed 930, dropped-busy 4097.
  - The worker is the bottleneck.
  - The motion gate is not: it marks every frame with a face in view as moving (checked on the clips).

**ENTRY geometry (for INT, P1):**
- The entry decided 0–2 of 36 in shadow at 4 cores (legacy in the same runs: 1–2; legacy alone: 4–6).
- With the gate area 2074x432 letterboxed into 640 (scale 0.31), a 60–110 px face reaches SCRFD at ~18–34 px.
- Of the few entry tracks, most ended as stranger or insufficient: the employee was never granted at ENTRY in shadow.
- The real-footage gate area (3408x456) gives ~11 px (PIPE).
- INT8 is fixed at 640, so a larger detector input needs P1: an aspect-preserving input, or tiling.

## Safety rechecks on rc2 (worker threads changed how results reach the host)

- **Shadow never acts** (both gates shadow INT8, legacy watcher off, enrolled passages looping, 180 s, fresh PostgreSQL gateway at 4 cores): **pass**.
  - 0 access logs, door LOCKED, no UNLOCK event.
  - `pipeline_shadow_result` events were emitted, with no image, pixel, crop or embedding fields (ids, timings and bases only).
  - 0 credential-bearing URLs in the log.
- **Fail closed** (`FACE_ENGINE=onnx`, no models, both gates shadow, harness streams configured, 90 s): **pass**.
  - Streams run, but 0 frames reach inference (`contextOk:false`, "no decision context").
  - 0 decisions, 0 access logs, door LOCKED.
- **Contract suite on rc2:** 9 pass, 0 fail.
  - Recovery after a drop 4.4 s; stale detected in 50 ms.
  - Burst peak 12 events/s, reported, not asserted.
- Not re-run on rc2: the full integration and security suites. rc2 changes only the pipeline block of `server.ts`, `src/server/pipeline/**` and `package.json`; PIPE ran integration 197/0 on SQLite and PostgreSQL. For a tag, `run-signoff.sh rc2` must be re-run on the final tree.

## Conditions for (ii), EXIT-only shadow as a stability soak (owner decision)

- **Settings:**
  - `PIPELINE_MODE_EXIT=shadow`, `PIPELINE_MODE_ENTRY=legacy`;
  - `PIPELINE_DETECTOR_VARIANT=int8`, `PIPELINE_ORT_THREADS=1`, `PIPELINE_WORKER_NICE=10`;
  - `CAMERA_ALLOWED_HOSTS=192.168.60.1,192.168.10.40`;
  - `/data/models` mounted with `det_10g_int8.onnx` next to the FP32 files (compose pass-through: PIPE P2).
- **Expected cost:** about +1.3 cores continuously (C: 1.8 cores in total vs 0.5 legacy-only), mainly the always-open EXIT decode.
- **Roll back** (set `PIPELINE_MODE_EXIT=legacy`, restart) if any of these holds for 10 minutes:
  - host load average > 7;
  - legacy EXIT scan p50 more than 10% above its pre-deploy value;
  - `/api/health` p95 more than +100 ms;
  - any pipeline reconnect not explained by an NVR/camera event.
- **What the soak can and cannot show:** it can show stability, reconnect behaviour and the shadow-never-acts property on real traffic. It **cannot** show the section-1 targets: expect about 30% of passers-by decided.

## What would move this to GO for both gates

1. **Throughput:** recognition must keep up with ≥ 4 frames/s while faces are in view. Options (owners PERF/PIPE):
   - a second worker, or a pooled recogniser, so detection and ArcFace don't serialise;
   - ArcFace on fewer, better frames (the tracker already asks for about 2 per decision);
   - an INT8 ArcFace that passes the drift bar;
   - a CPU budget decision by the owner (P4). Uncapped, both gates cost > 3 cores even on an empty scene.
2. **Idle cost:** two always-open decoders plus 1 fps keep-alive inference is about 3 cores on an empty scene, against the ≤ 0.5 target. Options: skip-frame decoding (`-skip_frame nonref`, STR), or a lower keep-alive rate while no motion.
3. **ENTRY geometry (P1),** as above.
4. **Coverage re-test:** scripted replay, both gates, same bar. Then the NVR replay with the real gallery before `live`.

## Evidence

- **Committed, anonymised metrics:** `tests/master/results/2026-09-27-rc2-*.{json,md}`, including the aborted uncapped run.
- **Raw data (0700):** `/data/test-clips/results/20260927T09*-rc2-*`, `…T10*-rc2-*`, `…T11*-rc2-*`: SSE, watcher polls, CPU/health/load samples, gateway logs, `*.played.*` re-scores.

Reviewer (MT), 2026-09-27: (i) NO-GO; (ii) NO-GO against the full bar, CONDITIONAL GO as a stability-only soak if the owner accepts the conditions above.
