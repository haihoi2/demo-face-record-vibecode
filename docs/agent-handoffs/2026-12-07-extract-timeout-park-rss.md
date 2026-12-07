# Agent handoff

## Task

- **Title:** Face extraction timeout must not abort the server; memory notice on RSS (#598)
- **Owner/agent:** Hermes (INT), session FACEDETECT-6.52-4
- **Acceptance criteria:**
  - A per-task timeout in the off-thread extraction pool never calls `worker.terminate()` on a worker that is still inside its task.
  - The timed-out worker is parked, a replacement starts at once (at most one parked worker per slot), the parked worker is terminated after it answers or forgotten if it exits.
  - The `[Memory]` check also warns once on process RSS (`MEMORY_WARN_RSS_MB`, default 8192).
- **Scope explicitly excluded:** the same pattern in `gatePipeline.ts:484` and `presenceHost.ts:505` (frame watchdog terminates a busy worker); pool shutdown still terminates workers (only at process exit).

## Source control

- **Branch/worktree:** `fix/extract-timeout-rss`, `.claude/worktrees/extract-timeout`
- **Base SHA:** 275ebf4 (live)
- **Commit SHA(s):** see PR
- **Rebased/updated before handoff:** yes (origin/main = base)

## Ownership

- **Files owned:** `src/server/faceExtractPool.ts`, `src/server/gateCameraHealth.ts`, `server.ts` (memory block only), `.env.example`, `tests/faceExtractPool.test.ts`, `tests/gateCameraHealth.test.ts`, this handoff
- **Files forbidden/not touched:** `src/server/db.ts`, `src/types.ts`, UI
- **`server.ts` touched:** yes (Hermes is the integrator)
- **Other hotspot touched:** no

## Changes

- **Behavior changed:**
  - Incident 06/12/2026 15:34Z: `[faceExtractPool] worker #2 timed out`, then `terminate called after throwing an instance of 'Napi::Error'`; the gateway process aborted and Docker restarted it (about 20 s without recognition).
  - Cause: `retire()` called `worker.terminate()` while the worker was inside an onnxruntime call; the addon throws Napi::Error with no JS frame and std::terminate aborts the whole process.
  - Now: timeout and config-change-with-task-in-flight call `park()`: the task is rejected `timeout` as before, the worker leaves service without terminate, a replacement is spawned. When the parked worker posts its late result it is idle and is terminated; its result is ignored. If it exits it is just forgotten. A slot holds at most 1 parked worker; past that it waits for one to finish before starting another thread.
  - Telemetry: `faceExtract.parked` (count).
  - Memory: heap was 79 MB (2 %) after 9 h while RSS was 3.4 GB, and RSS was 7.7 GB before the 06/12 restart, so the heap-percent notice would never fire. New RSS notice with hysteresis (re-arm below 90 %), same route "Camera cổng mất kết nối".
- **API/event contracts added or changed:** additive telemetry field `parked`.
- **Schema/migration changed:** no
- **Environment/configuration changed:** `MEMORY_WARN_RSS_MB` (default 8192, 0 = off).
- **Security/privacy impact:** none; chat text carries MB and uptime only.

## Verification

```text
focused: node --import tsx --test tests/faceExtractPool.test.ts tests/gateCameraHealth.test.ts -> 57 pass, 0 fail
unit:    docker run smartface-tests:extract-timeout (tester target) -> exit 0, tests 1634, pass 1624, fail 0, skipped 10
lint:    npm run lint -> exit 0
build:   npm run build -> exit 0
integration (disposable server + PG on internal 192.168.251.0/24): tests 457, pass 449, fail 3, skipped 5
  the 3 fails are the known baseline (N-gates security x2, stranger group editing), same as on 275ebf4
real-worker repro (real onnxruntime, 4K JPEG, 1 CPU, task ~1.5 s, timeout 900 / 1200 ms, 15 tasks):
  old pool (275ebf4): first timeout -> "terminate called after throwing an instance of 'Napi::Error'", process aborted
  new pool: 15 timeouts, 15 parked, 0 left parked at the end, process alive
```

- **Not run and why:** none of the gates skipped.
- **Manual verification:** repro script `/home/dev-admin/build-extract-timeout/park/run.ts`.

## Data and deployment

- **Rollback:** previous image tag (set at deploy), about 1 minute.
- **Backward compatibility:** same error codes to callers; one extra telemetry field.
- **Deployment/restart required:** yes (image rebuild), needs owner "deploy".

## Risks and follow-up

- **Known risks:** a worker that truly never returns stays parked forever (one thread plus its models per slot); the slot then serves with the replacement, and a second hang leaves the slot waiting. Visible as `faceExtract.parked`.
- **Follow-up:** apply the same park-then-terminate rule to the pipeline and presence frame watchdogs; graceful worker exit on shutdown.
- **Requested integration action/order:** merge after review, deploy on owner approval.
