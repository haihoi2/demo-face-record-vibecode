# Agent handoff

## Task

- **Title:** Send a chat message once more after a transient failure
- **Owner/agent:** INT/Hermes (integration owner)
- **Acceptance criteria:** an attendance message, a stranger alert, or a channel message (presence, camera health, notification routes) that fails with a timeout, a network error, an unresolved name, or a 5xx/429 answer is sent again once after 2 s. A policy refusal, a redirect and other 4xx answers are never retried. Each message is tried at most twice.
- **Scope explicitly excluded:** the door-controller command (never retried: a repeated unlock is a physical action); a persistent outbox or queue.

## Source control

- **Branch/worktree:** `fix/chat-retry-once`, /home/dev-admin/build-chatretry/wt
- **Base SHA:** d96a827
- **Commit SHA(s):** see the PR
- **Rebased/updated before handoff:** yes

## Ownership

- **Files owned:** `src/server/chatRetry.ts` (new), `tests/chatRetry.test.ts` (new), `server.ts`
- **Files forbidden/not touched:** `src/server/db.ts`, `src/types.ts`, UI
- **`server.ts` touched:** yes (integrator)
- **Other hotspot touched:** no

## Changes

- **Files changed:** above plus this handoff.
- **Behavior changed:** `sendEtonWebhook`, `sendStrangerWebhook` and `postToChannel` share `postChatOnce` (the same guard, 7 s timeout, no redirect, body cut to 500) wrapped by `withOneChatRetry`. The destination guard runs again on the second try, so a DNS answer that comes back is used and a URL that became refused is still refused. A retry logs `[Webhook] Gửi lại <loại> một lần sau lỗi tạm thời (<lý do>).`; a success on the second try adds `(lần gửi thứ 2)` to the dispatch line. The webhook log entry records the last try.
- **API/event contracts added or changed:** none.
- **Schema/migration changed:** none.
- **Environment/configuration changed:** none.
- **Security/privacy impact:** no URL or token in the new log lines (only the reason code). Redirects are still not followed.

## Verification

```text
command: docker build --target tester; npm test; npm run lint; npm run build (network none, 2.5 CPU)
result: see the PR body
```

- **Not run and why:** not exercised against the live chat server (no mutating test on live).
- **Manual verification:** the new test drives real `fetch` against a closed local port (TypeError: fetch failed, retried once) and a local server answering 503 then 200.

## Data and deployment

- **Forward migration:** none.
- **Rollback or compensation:** revert the commit, or roll the image back.
- **Backward compatibility:** same payloads, same log records.
- **Data retention/deletion impact:** none.
- **Deployment/restart required:** yes (image rebuild), owner approval needed.

## Risks and follow-up

- **Known risks:** a timed-out POST may have reached the chat server, so a retry can show the message twice. Chosen over losing it. A failing chat server costs up to 2 x 7 s + 2 s per message; the senders are not awaited on the scan path, except the two "send test" routes.
- **Unresolved questions:** none.
- **Dependencies on other agents/commits:** none.
- **Requested integration action/order:** independent of `feat/stream-stall-by-gate`.
