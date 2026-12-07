# Agent handoff

## Task

- **Title:** Pipeline and presence frame watchdogs must not terminate a busy worker (follow-up of PR #6)
- **Owner/agent:** Hermes (INT), session FACEDETECT-6.52-4
- **Acceptance criteria:**
  - A hung pipeline/presence worker (no frame answer within frameTimeoutMs) is asked to `stop` and terminated only after it posts `stopped`, or forgotten if it exits.
  - The same for a worker that does not answer `stop` within stopTimeoutMs on pipeline/presence stop.
  - At most 1 parked worker per pipeline or presence model slot; a further hang defers the restart until a parked worker is gone.
- **Scope explicitly excluded:** extraction pool (done in PR #6, own mechanism); worker code unchanged.

## Source control

- **Branch/worktree:** `fix/worker-park-pipeline-presence`, `.claude/worktrees/worker-park`
- **Base SHA:** 982416d (live)
- **Rebased/updated before handoff:** yes

## Ownership

- **Files owned:** `src/server/workerPark.ts` (new), `src/server/pipeline/gatePipeline.ts`, `src/server/presence/presenceHost.ts`, `tests/workerPark.test.ts` (new), `tests/pipelineHost.test.ts`, `tests/presenceHost.test.ts`, this handoff
- **Files forbidden/not touched:** `server.ts`, `src/server/db.ts`, `src/types.ts`, UI, worker entry files
- **`server.ts` touched:** no

## Changes

- **Behavior changed:** `workerDown(..., busy=true)` / `down(..., busy=true)` from the frame watchdog park the worker via `parkWorker()` (post `stop`, terminate on `stopped`, forget on `exit`). Dead workers (error, exit, could not start) are terminated as before. `stop()`/`stopSlot()` park instead of terminate when `stopped` did not arrive in time. Restart is deferred while more than `MAX_PARKED_PER_OWNER` (1) workers of the owner are parked.
- **Why `stopped` and not "next message":** both worker cores serialise frames, ticks and `stop` on one promise chain and post `stopped` when the chain is idle; `stats` is posted by a timer and does not prove idleness.
- **API/event contracts, schema, environment:** none.

## Verification

```text
focused: workerPark + pipelineHost + presenceHost + gatePipeline tests -> 45 pass, 0 fail
unit:    tester image smartface-tests:worker-park -> exit 0, tests 1639, pass 1629, fail 0, skipped 10
lint:    exit 0
build:   exit 0
integration (disposable server + PG, internal 192.168.251.0/24): tests 457, pass 449, fail 3 (known baseline), skipped 5
```

- **Not run and why:** no real-ONNX repro for these two hosts; the native abort on terminate mid-ORT was reproduced for the extraction worker in PR #6, and here the fake workers check the protocol (stop sent, no terminate before `stopped`, deferral).

## Data and deployment

- **Rollback:** previous image tag set at deploy, about 1 minute.
- **Deployment/restart required:** yes, needs owner "deploy".

## Risks and follow-up

- **Known risks:** a worker that never finishes stays parked (one thread plus models); a second hang on the same owner then holds the restart until the first finishes, so that pipeline/presence slot stays down. Logged as "restart waits for one to finish". Before, the same situation aborted the whole gateway.
