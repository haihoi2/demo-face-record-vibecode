# Agent handoff

## Task

- **Title:** Per-gate wait before a stalled camera stream is reconnected
- **Owner/agent:** INT/Hermes (integration owner)
- **Acceptance criteria:** `PIPELINE_STALL_MS_BY_GATE` (`<gate>:<ms>` pairs, 1000-30000) sets how long a gate's stream may send no data before the reader kills FFmpeg and reconnects. Unset gates keep 1000 ms. A frame older than 1000 ms is still never handed out (`latest()` keeps `staleMs`).
- **Scope explicitly excluded:** the snapshot and presence frame age limits; the first-frame timeout; the back-off.

## Source control

- **Branch/worktree:** `feat/stream-stall-by-gate`, /home/dev-admin/build-stall/wt
- **Base SHA:** d96a827
- **Commit SHA(s):** see the PR
- **Rebased/updated before handoff:** yes

## Ownership

- **Files owned:** `src/server/pipeline/streamReader.ts`, `tests/streamReader.test.ts`, `server.ts`, `docker-compose.yml`, `.env.example`
- **Files forbidden/not touched:** `src/server/db.ts`, `src/types.ts`, UI
- **`server.ts` touched:** yes (integrator)
- **Other hotspot touched:** no

## Changes

- **Behavior changed:** new reader option `stallMs` (default and floor `staleMs`) used only by the watchdog's "no frame for N ms" verdict. `pipelineStallMsForGate` parses the variable; server.ts reads it at each pipeline start and logs `Nối lại luồng khi mất hình quá N ms` when set.
- **Why:** 57 h of entry logs (Dec 2026): 53 of 59 reconnects were "stale" with gaps of 1002-1391 ms (median 1116), each reconnect cost 2-18.3 s without frames (median 4.3 s, 279 s total). Exit had 3.
- **API/event contracts added or changed:** none.
- **Schema/migration changed:** none.
- **Environment/configuration changed:** new optional `PIPELINE_STALL_MS_BY_GATE`, passed through `docker-compose.yml`, documented in `.env.example`. Intended live value `entry:3000`: a live `.env` change that needs owner approval with the deploy.
- **Security/privacy impact:** none.

## Verification

```text
command: docker build --target tester; npm test; npm run lint; npm run build (network none, 2.5 CPU)
result: see the PR body
```

- **Not run and why:** no live camera test (needs a deploy).
- **Manual verification:** fake-clock tests: a 2.5 s pause with stallMs 3000 does not reconnect while `latest()` returns null after 1 s; a 3.25 s pause reconnects; default and values below staleMs keep 1 s.

## Data and deployment

- **Forward migration:** none.
- **Rollback or compensation:** remove the variable from `.env` and recreate the container (back to 1 s), or roll the image back.
- **Backward compatibility:** without the variable, behavior is unchanged.
- **Data retention/deletion impact:** none.
- **Deployment/restart required:** yes, owner approval needed.

## Risks and follow-up

- **Known risks:** a stream that really dies on the entry gate is now noticed after 3 s instead of 1 s. In that window the door scan still takes no shared-stream picture older than 1.5 s (`DOOR_SCAN_SNAPSHOT_MAX_AGE_MS`); past that it opens its own RTSP grab, the same fallback it uses today while the stream reconnects. The pipeline gets no frame older than 1 s.
- **Unresolved questions:** whether the new office camera needs it (2 reconnects in 23 h: no).
- **Requested integration action/order:** independent of `fix/chat-retry-once`.
