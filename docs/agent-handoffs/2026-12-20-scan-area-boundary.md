# Agent handoff

## Task

- **Title:** Gate scan can be limited to the stream's area; the dashboard draws that recognition boundary (US #422, https://taiga.eton.vn/project/ithelpdesk-2026/us/422)
- **Owner/agent:** Hermes (integration owner)
- **Acceptance criteria:**
  - With `roiLimitsScan: true` on a stream that has an area, a gate scan (watcher and manual, the path that can open a door) uses only faces whose centre is inside the area. Faces outside are dropped before matching: no grant, no stranger row.
  - Without the flag nothing changes: a scan looks at the whole picture, as on main.
  - The monitoring dashboard shows, for every stream that has an area, a diagram of the real-time scan area with a legend that says whether the door-opening gate scan is bound to the same area, plus the number of faces the last scan left out.
  - The flag is set in the existing area editor (operator and above).
- **Scope explicitly excluded:** the real-time pipeline (it already crops to the area), entry/exit gate settings, any camera picture on the dashboard (owner decision 2026-09-26 stands: the boundary is a diagram).

## Source control

- **Branch/worktree:** `feat/scan-area-boundary`, `/home/dev-admin/build-roi422/wt`
- **Base SHA:** e43b644
- **Commit SHA(s):** see PR
- **Rebased/updated before handoff:** yes (origin/main = e43b644)

## Ownership

- **Files owned:** `server.ts` (gate scan + stream sanitiser), `src/server/pipeline/gateArea.ts`, `src/utils/gateArea.ts`, `src/components/ScanAreaHint.tsx` (new), `src/components/GateAreaEditor.tsx`, `src/components/CameraDashboard.tsx` (3 lines), `tests/scanArea.test.ts` (new)
- **Files forbidden/not touched:** face engine, fusion, door controller, pipeline reader
- **`server.ts` touched:** yes
- **Other hotspot touched (`src/server/db.ts`, `src/types.ts`, shared context):** `src/server/db.ts` and `src/types.ts`, one optional field each (`roiLimitsScan`), plus `facesOutsideArea` on the per-stream scan result type; this handoff

## Changes

- **Files changed:** as above
- **Behavior changed:** only for a stream saved with `roiLimitsScan: true` and a real area: its gate scans ignore faces whose box centre is outside the area. Default (flag absent) is unchanged.
- **API/event contracts added or changed:** stream record gains optional `roiLimitsScan` (stored only as `true`); `PUT /api/camera-streams/:gate/streams/:streamId` accepts it; scan result stream rows (HTTP and the `gate_watch_result` event) gain optional `facesOutsideArea` when > 0.
- **Schema/migration changed:** none (field lives in the camera config JSON).
- **Environment/configuration changed:** none.
- **Security/privacy impact:** narrows what a door-opening scan accepts; never widens it. Faces outside the area are no longer stored as stranger rows for that stream. No new picture is shown anywhere.

## Verification

```text
command: docker build --target tester -t smartface-tests:roi422 . ; docker run --rm --network none --cpus 2.5 smartface-tests:roi422 npm test
result:  exit 0; tests 1681, pass 1671, fail 0, skipped 10
command: ... --entrypoint npm smartface-tests:roi422 run lint
result:  exit 0
command: ... --entrypoint npm smartface-tests:roi422 run build
result:  exit 0
command: /home/dev-admin/build-roi422/dev.sh  (isolated gateway on an --internal network, real engine, a 14 s test clip looped over RTSP, manual gate scans)
result:  PASS
  A whole picture, no limit:            24/24 scans ok, 61 faces used, 0 outside
  B area away from the faces, limit ON: 24/24 scans ok,  0 faces used, 83 outside
  C same area, limit OFF:               24/24 scans ok, 78 faces used, 0 outside
  D area around the faces, limit ON:    24/24 scans ok, 67 faces used, 0 outside
  E no area, limit sent true:           12/12 scans ok, 34 faces used, 0 outside
  0 unhandled errors; host route to the NVR unchanged after the run
```

- **Not run and why:** integration suite (no route or persistence shape change beyond an optional JSON field; the isolated run above covers the route). The watcher trigger was not exercised in the isolated run: it calls the same `performGateScan`.
- **Manual verification:** the dashboard diagram was rendered from the component with the built stylesheet and viewed in headless Chromium (three areas, with and without the scan limit). The editor checkbox was NOT viewed in a browser.

## Data and deployment

- **Forward migration:** none.
- **Rollback or compensation:** previous image; a stream saved with the flag keeps the field in the config JSON, which the old code ignores (scan goes back to the whole picture).
- **Backward compatibility:** old UI against new server and new UI against old server both work (the editor reports "not applied" if the server does not return the flag).
- **Data retention/deletion impact:** fewer stranger rows from streams that use the limit.
- **Deployment/restart required:** yes (image rebuild).

## Risks and follow-up

- **Known risks:** the test is "box centre inside the area": a face on the edge flips with small movements. An area drawn too small silently stops grants at that gate; the dashboard shows the left-out count to make that visible.
- **Unresolved questions:** whether entry and exit should use the limit too (not changed here).
- **Dependencies on other agents/commits:** none.
- **Requested integration action/order:** merge, deploy with owner approval, then set the area and the flag on gate `cam-cua-vao-office`.
