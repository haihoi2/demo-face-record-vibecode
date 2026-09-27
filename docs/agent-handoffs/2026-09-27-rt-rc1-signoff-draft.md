# Sign-off DRAFT: real-time pipeline rc1, part 1 (replay acceptance)

- **Tree under test:** `release/rt-pipeline` @ `d8fcd13` (all W1 branches + INT W2 shadow wiring), detached worktree
  `rt-mt-rc1`; test image built from it. MT suites and tools from `feat/rt-mt` (mounted over the image copy).
- **Environment:** isolated containers `*-rt-mt`, gateway `--cpus 2` (brief), throwaway PostgreSQL on tmpfs, MediaMTX
  harness, code defaults (detector FP32 640, `FACE_ORT_THREADS` 2, `PIPELINE_FPS` 8). Nothing live was touched; the NVR
  set was matched against the real gallery through a READ-ONLY `COPY … TO STDOUT` of `face_templates` and employee ids
  (pseudonymised, no names/photos) into the tmpfs database.
- **Part 2** (regression, security with the NET guard, shadow-never-acts, fail-closed on `fb73ac7`) follows in
  `2026-09-27-rt-rc1-signoff.md`.

## Recommendation: NO-GO for deploying rc1 to dev in shadow mode

Shadow mode is SAFE (it never unlocked, never wrote an access log, stored no image and leaked no credential in any
run), but in this build it is **not functional and it degrades the live legacy path**:

1. **No shadow decision at all** in 4 replays (scripted and real footage, full frame and entry gate area; each run
   has 72 scripted or 9 real decidable person-passages): 0 `pipeline_shadow_result` events in total.
2. **Reconnect storm**: every run shows 25-39 stream reconnects per gate in ~17 min (a healthy stream: 0). On dev
   that is ~2 extra RTSP sessions per minute per gate against the NVR/camera, the opposite of the plan's goal.
3. **The legacy watcher and the HTTP API slow down** when shadow runs in the same process (both gates, 2 cores,
   60 s, same clips): `/api/health` p95 431 -> 1301 ms (max 830 -> 2329 ms); legacy scan duration p50 3.0 -> 4.5 s
   (max 6.5 -> 10.4 s); legacy looks per minute -21%. The legacy watcher is what opens the door on dev.
4. CPU: the pipeline alone costs 1.1-1.8 cores busy while producing nothing (legacy: 0.5-0.6).

Deploying would add risk to the door path and give no shadow data to compare, so the 24 h soak could not start.

### Root cause (F11, blocker; owners INT/STR/PERF)

`GatePipeline` runs SCRFD + ArcFace on the Node main thread. Measured in the test image at 2 cores: detection at
640 input ~550 ms, each embedding 400-600 ms, event-loop blocks up to 624 ms per call (FP32; INT8 detector: 460 ms,
total -24%). `StreamReader` reads the FFmpeg pipe and runs its stale watchdog (`staleMs` 1000, `setInterval`) on the
same event loop, so a busy loop looks like a dead camera:

| Reader only, 30 s, entry 4K clip | frames | reconnects |
|---|---|---|
| full frame, no load | 205 | 0 |
| full frame, 600 ms event-loop blocks (the measured inference cost) | 1 | 2 (never gets a first frame within 10 s: 24 MB frames back up) |
| gate area, no load | 209 | 0 |
| gate area, 600 ms blocks | 14 | 3 (stale -> reconnect loop) |
| exit 1080p, 600 ms blocks | 4 | 3 |

Each reconnect restarts FFmpeg, waits for a keyframe (entry: up to 4 s), backs off up to 30 s; the tracker never
sees enough consecutive frames to confirm a track (0 even "insufficient" outcomes).

**Proposed fix (retest criteria below):**
- run pipeline inference off the main thread (a `worker_threads` worker per gate, or the existing `faceWorkerPool`),
  so the pipe is drained and the watchdog/HTTP stay responsive;
- make stale detection robust to consumer stalls (count bytes arriving on the pipe, or discount the watchdog's own
  tick drift before declaring the stream stale);
- keep the entry gate area on by default (cuts the 4K frame from 24 MB to ~5 MB and lets the 640 detector see
  60 px faces), and consider the INT8 detector (PERF) to cut total loop time by ~a quarter.
- **Retest bar before a dev deploy in shadow:** scripted replay with both gates in shadow and the legacy watcher on:
  processed >= 4 fps per gate, 0 reconnects on a healthy stream, shadow decisions for >= 90% of decidable persons,
  `/api/health` p95 within +100 ms and legacy scan p50 within +10% of legacy-only.

## Replay results (section-1 metrics)

Clip sets: **scripted** = 2 x 1000 s sequences, 80 passages, 72 person-passages with an exact first-60-px moment,
faces shifted 0-3 s over the keyframe phase; **NVR** = 41 real passages from the 46 exported clips (18 entry, 23 exit,
fillers between them), weak labels from the access log plus a detector scan: of 104 logged people only **9** ever
show a clear face >= 60 px (4 entry, 5 exit), the rest are reported as "not usable" and excluded from missed%.
Legacy runs: both gates legacy, gap 3 s, 1 frame. Shadow runs: `PIPELINE_MODE_*=shadow`, legacy watcher OFF (the
pipeline measured alone), decisions scored from `pipeline_shadow_result` (`MT_DECISIONS=shadow`).

| Run | Gate | Persons (+not usable) | Latency p50 / p95 | Missed | Outcomes/person/passage | False accepts | False rejects | Phantom |
|---|---|---|---|---|---|---|---|---|
| scripted legacy | ENTRY | 36 | 4.09 s / 6.46 s | 86.1% (31) | 0.13 | 0 | 0 | 0 |
| scripted legacy | EXIT | 36 | 3.45 s / 5.93 s | 69.4% (25) | 0.35 | 0 | 2 | 0 |
| scripted shadow, full frame | ENTRY | 36 | n/a | 100% (36) | 0 | 0 | 0 | 0 |
| scripted shadow, full frame | EXIT | 36 | n/a | 100% (36) | 0 | 0 | 0 | 0 |
| scripted shadow, entry gate area | ENTRY | 36 | n/a | 100% (36) | 0 | 0 | 0 | 0 |
| scripted shadow, entry gate area | EXIT | 36 | n/a | 100% (36) | 0 | 0 | 0 | 0 |
| NVR legacy | ENTRY | 5 (+40) | 3.06 s / 3.06 s | 60% (3) | 0.08 | 0 | 1 | 0 |
| NVR legacy | EXIT | 5 (+54) | n/a | 100% (5) | 0 | 0 | 0 | 1 |
| NVR shadow, full frame | ENTRY | 4 (+41) | n/a | 100% (4) | 0 | 0 | 0 | 0 |
| NVR shadow, full frame | EXIT | 5 (+54) | n/a | 100% (5) | 0 | 0 | 0 | 0 |
| NVR shadow, entry gate area | ENTRY | 4 (+41) | n/a | 100% (4) | 0 | 0 | 0 | 0 |
| NVR shadow, entry gate area | EXIT | 5 (+54) | n/a | 100% (5) | 0 | 0 | 0 | 0 |

Every decided person got exactly one outcome (no duplicates) in every run. The NVR legacy "phantom" is one exit
decision in a filler (empty) segment; the NVR false reject and the scripted false rejects are the employee's second
view. NVR false accepts/rejects are against WEAK labels (the legacy log): read them as disagreements to review.

| CPU, gateway container (cores) | watchers off | idle (empty scene) | busy (passages) |
|---|---|---|---|
| scripted legacy | 0.02 | 0.73 (p95 1.50) | 0.55 (p95 1.60) |
| scripted shadow, full frame | 0.02 | 1.14 (p95 2.05) | 0.57 (p95 2.04) |
| scripted shadow, entry gate area | 0.02 | 1.06 (p95 2.06) | 0.28 (p95 2.03) |
| NVR legacy | 0.00 | 0.60 (p95 1.63) | 0.48 (p95 1.42) |
| NVR shadow, full frame | 0.01 | 1.46 (p95 2.05) | 1.74 (p95 2.05) |
| NVR shadow, entry gate area | 0.01 | 1.78 (p95 2.05) | 1.81 (p95 2.05) |

("watchers off" = nothing published yet; shadow p95 of 2.05 = the 2-core cap, i.e. saturated in bursts. The low busy
mean of some shadow runs is time spent waiting in reconnect back-off, not efficiency.)

| Shadow pipeline | Gate | frames processed/s | employee / stranger / insufficient | embeddings per decision | loop time p50 / p95 | reconnects | log issues |
|---|---|---|---|---|---|---|---|
| scripted, full frame | ENTRY | 0 | 0 / 0 / 0 | n/a | 1403 / 1774 ms | 34 | 2 probe retries |
| scripted, full frame | EXIT | 0.2 | 0 / 0 / 0 | n/a | 1205 / 1710 ms | 39 | 2 probe retries |
| scripted, entry gate area | ENTRY | 0 | 0 / 0 / 0 | n/a | 1187 / 1308 ms | 35 | 3 probe retries |
| scripted, entry gate area | EXIT | 0.1 | 0 / 0 / 0 | n/a | 1221 / 1695 ms | 35 | 2 probe retries |
| NVR, full frame | ENTRY | 0 | 0 / 0 / 0 | n/a | 1067 / 1240 ms | 30 | 2 probe retries |
| NVR, full frame | EXIT | 1.0 | 0 / 0 / 0 | n/a | 609 / 1194 ms | 29 | 2 probe retries |
| NVR, entry gate area | ENTRY | 1.0 | 0 / 0 / 0 | n/a | 700 / 962 ms | 35 | 3 probe retries |
| NVR, entry gate area | EXIT | 0.4 | 0 / 0 / 0 | n/a | 917 / 1124 ms | 25 | 2 probe retries |

"Probe retries" = `[Pipeline X] Không đọc được kích thước khung hình…; thử lại sau 30s` at start-up (the harness
path is not published yet; expected). The reconnects themselves are **not logged** (only visible in the watcher
runtime `pipelineState.reconnects`) — F12 below.

Legacy look cadence (rc1): scripted entry a look every 8.0 s (frame grab 3.9 s waiting for the 4 s keyframe), exit
6.0 s; NVR entry 7.4 s, exit 4.5 s (grab 0.7 s).

Gate area used for the entry camera: NVR set `{x 0.0946, y 0.3665, w 0.8874, h 0.2111}` = the 2nd-98th percentile
box of every clear >= 60 px face the detector found in the 19 entry clips, plus a 4% margin
(`/data/test-clips/nvr/usable-areas.json`); scripted set `{x 0.24, y 0.30, w 0.54, h 0.20}` (the lanes faces walk in).
Set through `PUT /api/camera-streams/entry/streams/mt-entry {roi}`; the gateway logged `vùng cổng …` and used it.

## Other checks

- **pipeline-contract suite on rc1:** 9/9 pass (FrameSource over the harness: geometry, ~8 fps, stale in ~0.1 s,
  recovery 4.4 s, burst reported not asserted per INT's F10 decision (peak 17 events/s, no backlog), no credentials,
  stop(); tracker: crossing without id swap, 0.5 s occlusion, dropped frames). The contract suite does not load a
  detector, which is why it passes while the integrated pipeline livelocks.
- **Security during the replays:** no access log from any shadow gate, no unlock, `pipeline_shadow_result` carries no
  image/embedding fields, 0 credential-bearing URLs in 6 gateway logs.
- **Ground-truth quality (NVR):** 94 of 104 logged people never show a clear >= 60 px face at 5 fps (most exports
  predate the 60 px floor, 2026-09-26). The real-footage verdict therefore rests on 9 people; the scripted set
  (72 exact person-passages) is the statistically meaningful one.

## Findings for owners

- **F11 (blocker, INT/STR/PERF):** inference on the main thread + event-loop-bound stale watchdog -> reconnect
  livelock, no shadow decisions, legacy/HTTP slowed. Fix and retest bar above.
- **F12 (medium, STR/INT):** reader reconnects/stale are not logged, only counted in the runtime; the dashboard shows
  them, the server log does not. Log state transitions (rate-limited, redacted).
- **F13 (low, MT/INT):** NVR clips concatenated from different recordings produce non-monotonic DTS warnings in the
  replay sequences; harmless for the harness, noted for anyone reusing them.

## Evidence (not committed; 0700)

`/data/test-clips/results/20260927T*-rc1-*` (metrics JSON/MD, SSE + watcher polls, CPU samples, gateway logs);
committed anonymised metrics: `tests/master/results/2026-09-27-rc1-*.json|md`.
