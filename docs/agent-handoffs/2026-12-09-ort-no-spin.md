# Agent handoff

## Task

- **Title:** `FACE_ORT_ALLOW_SPINNING=0`: idle ONNX threads sleep instead of busy-waiting (#605, https://taiga.eton.vn/project/ithelpdesk-2026/task/605)
- **Owner/agent:** Hermes (INT), session FACEDETECT-6.52-4
- **Acceptance criteria:**
  - With `FACE_ORT_ALLOW_SPINNING=0` every face session (door engine, extract pool, pipeline workers) is created with `session.intra_op.allow_spinning=0`.
  - Unset, blank or any other value: session options are exactly as before.
  - The engine-ready log line states `spinning=off|on|default`.
- **Scope explicitly excluded:** thread counts, worker counts, CPU reservation for the container, presence model sessions.

## Source control

- **Branch/worktree:** `fix/ort-no-spin`, `/home/dev-admin/build-spin/wt`
- **Base SHA:** a6b7c72 (live)
- **Commit SHA(s):** a918d30 plus this handoff
- **Rebased/updated before handoff:** yes (origin/main still a6b7c72)

## Ownership

- **Files owned:** `src/server/ortSessionOptions.ts` (new), `src/server/faceEmbedding.ts`, `tests/ortSessionOptions.test.ts` (new), `docker-compose.yml`, `.env.example`, this handoff
- **Files forbidden/not touched:** `server.ts`, `src/server/db.ts`, `src/types.ts`, UI
- **`server.ts` touched:** no

## Changes

- **Behavior changed:** none unless the variable is set to `0` or `1`. With `0`, intra-op threads sleep between runs. Recognition results do not depend on it, only timing.
- **API/event contracts, schema:** none.
- **Environment/configuration changed:** one optional variable, `FACE_ORT_ALLOW_SPINNING`, passed through `docker-compose.yml`, documented in `.env.example`.
- **Security/privacy impact:** none. No door-decision, threshold or policy code is touched.

## Verification

```text
unit:  docker run --network none smartface-tests:spin npm test (compose and example env mounted)
       exit 0, tests 1643, pass 1634, fail 0, skipped 9
lint:  exit 0
build: exit 0
```

Detector micro-benchmark, 4 CPUs, two repeats, median ms per frame:

| Setup | default | spinning off |
|---|---|---|
| 4 workers x 4 threads | 657-692 | 328-331 |
| 4 workers x 2 threads | 355-368 | 304-311 |
| 1 worker x 4 threads, alone | 103-104 | 116-117 |

Two-gate replica (isolated network, empty gallery, live settings, noon clips of 09/12, gateway capped at 8 CPUs,
live gateway running next to it). Each setup run twice, the second pair in reverse order:

| Measure | default, run 1 | default, run 2 | spinning off, run 1 | spinning off, run 2 |
|---|---|---|---|---|
| Exit frames processed | 1561 | 1586 | 1878 | 1927 |
| Entry frames processed | 1300 | 1382 | 1645 | 1721 |
| Exit people with >= 1 embedding, of 72 | 16 | 14 | 34 | 35 |
| Entry people with >= 1 embedding, of 76 | 3 | 2 | 23 | 17 |
| Exit door scan, median ms | 3736 | 3717 | 3054 | 2634 |
| Entry door scan, median ms | 6087 | 6139 | 4740 | 4525 |
| Gateway CPU average | 722% | 738% | 693% | 731% |
| Worker error lines | 0 | 0 | 0 | 0 |

At a 5-CPU cap (one run each): exit frames 1202 vs 1419, exit door scan 6573 vs 5169 ms, entry door scan 10693 vs 8370 ms.

- **Not run and why:** integration suite (no route or persistence change). No measurement on the live gateway; the
  replica drops 75-86% of frames against 60-70% live, so live gains will differ in size.
- **Manual verification:** the 5 engine-ready lines of a replica run with the variable show `spinning=off`. The default runs used the live image (a6b7c72), which predates the log field; the `default` text is covered by the unit test only.

## Data and deployment

- **Forward migration:** none.
- **Rollback or compensation:** blank the variable in `.env` and recreate the container, or the image tag set at deploy; about 1 minute.
- **Backward compatibility:** full; default unchanged.
- **Data retention/deletion impact:** none. Test clips in `/data/test-clips/exit12-1209` are deleted by 08/01/2027.
- **Deployment/restart required:** yes, and the gain needs `FACE_ORT_ALLOW_SPINNING=0` in `.env`. Needs owner "deploy".

## Risks and follow-up

- **Known risks:** an engine that runs alone is about 12% slower per frame (103 to 116 ms). The live gateway always has
  several sessions, so this case does not occur there. Worker heartbeats and watchdog timeouts are unchanged.
- **Unresolved questions:** size of the gain on live; a CPU reservation or priority for the gateway container is a separate proposal.
- **Dependencies on other agents/commits:** none.
- **Requested integration action/order:** review, merge, then deploy on the owner's word; compare noon drop share and door-scan time with the day before.
