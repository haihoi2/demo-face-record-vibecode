# Agent handoff: gate camera down/back messages (#597) and server memory notice (#598)

## Task
- **Title:** Báo vào nhóm chat khi camera cổng mất kết nối; theo dõi bộ nhớ heap.
  - Taiga #597: https://taiga.eton.vn/project/ithelpdesk-2026/task/597
  - Taiga #598: https://taiga.eton.vn/project/ithelpdesk-2026/task/598
- **Owner/agent:** Hermes (INT), session FACEDETECT-6.52-4.
- **Acceptance criteria:**
  - A gate camera whose real-time reader does not stream for `GATE_CAMERA_OFFLINE_AFTER_SECONDS` (default 600) sends one message. When it streams again, one more message gives the outage length.
  - A reconnect shorter than the limit sends nothing.
  - No camera address or error text appears in the message.
  - Route "Camera cổng mất kết nối" is selectable per channel and defaults to the built-in channel.
  - A `[Memory]` line is logged at startup and every hour. One message is sent when heap use crosses `MEMORY_WARN_PERCENT` (default 85); it re-arms below 75%.
- **Scope explicitly excluded:**
  - Gates without a running real-time reader: their door-scan-only path is not watched.
  - The heap leak hunt itself (#598 step 2).
  - Docker address pools (#599): plan only.

## Source control
- **Branch/worktree:** `feat/gate-camera-health`, `.claude/worktrees/camera-health`.
- **Base SHA:** 9b025f0.
- **Rebased/updated before handoff:** yes (main unchanged since base).

## Ownership
- **`server.ts` touched:** yes. Hermes is the single writer.
- **Other hotspot touched:** none. `src/server/db.ts` and `src/types.ts` are unchanged.

## Changes
- **Files changed:**
  - New `src/server/gateCameraHealth.ts`: pure state machines and payloads.
  - `server.ts`:
    - Two pollers: the camera poll every 10 s, the memory poll every 60 s.
    - Hourly memory log.
    - `sendCameraHealthWebhook`.
  - `src/server/notificationChannels.ts` and `src/utils/notificationChannels.ts`: new route `cameraHealth`.
  - `.env.example`.
  - Tests:
    - New `tests/gateCameraHealth.test.ts`.
    - Route lists updated in the `notificationChannels*` tests.
- **API/event contracts:** `GET/PUT /api/notification-routes` gains the optional key `cameraHealth`. Stored documents without it read as the built-in channel.
- **Schema/migration:** none.
- **Environment:** `GATE_CAMERA_OFFLINE_AFTER_SECONDS` (0 to 86400, 0 = off) and `MEMORY_WARN_PERCENT` (0 to 99, 0 = off). Both optional.
- **Security/privacy impact:** the message carries the gate label, local time and duration only. No URL, host or ffmpeg error. It goes through the existing `postToChannel` with its send-time destination guard.

## Verification
- **Unit:** 1626 tests, 1616 pass, 0 fail, 10 skipped. Lint 0, build 0. Run in the tester image with `--network none`.
- **Integration**, full suite on a disposable gateway and throwaway PG on internal network 192.168.251.0/24 (route to 192.168.60.1 checked before and after): 457 tests, 449 pass, 3 fail, 5 skipped. The 3 failures are the known baseline: 2 N-gates security subtests and strangerClusterEdit.
- **Dev end-to-end, 06/12 05:08-05:14Z**, on isolated network `e2e-ch`. Fake camera mediamtx publishing an ffmpeg testsrc2 (synthetic, no faces). Real pipeline in shadow mode, `GATE_CAMERA_OFFLINE_AFTER_SECONDS=60`, webhook sink.
  - A, streaming 90 s: 0 messages.
  - B, publisher removed at 05:10:44: reader 404s and reconnects. At 05:11:47 one "MẤT KẾT NỐI từ 12:10 (đã 1 phút)" message, sink 200. Nothing more while down.
  - C, publisher back at 05:12:55: stream back after 154.7 s. At 05:13:27 one "đã hoạt động lại lúc 12:13, sau 2 phút mất kết nối" message.
  - The run showed a doubled "Camera Camera" in the label. It is fixed and covered by a test.
- **Not run and why:** no run against live (never).

## Environment notes found on the way
- Root on .52 held 129 of 128 inotify instances (k3d dev-grab plus containers). Vite dev server and mediamtx died with EMFILE.
- On 06/12, on hai.vo's request, `fs.inotify.max_user_instances` was raised to 1024 in `/etc/sysctl.d/60-inotify.conf`.
- Rollback: delete the file and run `sysctl -w fs.inotify.max_user_instances=128`.
- 192.168.250.0/24 is now `d24net` (re-made there on 29/11). Test networks use 192.168.251.0/24 until #599 lands.

## Data and deployment
- **Forward migration:** none.
- **Rollback:** previous image, tag it before deploy (`smartface-app:pre-camera-health`), about 1 minute.
- **Backward compatibility:** an older UI shows three routes and ignores the fourth. An older server rejects `cameraHealth` in a PUT, so deploy server and UI together (one image).
- **Requested integration action:** owner "deploy". After deploy, check health, check that runs rise, check a `[Memory]` line in the log, and check the route list shows "Camera cổng mất kết nối".
