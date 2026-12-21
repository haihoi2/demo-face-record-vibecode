/**
 * One retry for a chat message after a transient failure (src/server/chatRetry.ts).
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";

import { chatFailureRetryable, withOneChatRetry } from "../src/server/chatRetry";

const noSleep = async () => {};
const refusal = (code: string) => Object.assign(new Error(`${code}: x`), { code });
const abortError = () => Object.assign(new Error("This operation was aborted"), { name: "AbortError" });

describe("chatFailureRetryable", () => {
  it("retries timeouts, network errors, unresolved names, 5xx and 429", () => {
    assert.equal(chatFailureRetryable({ kind: "error", error: abortError() }), true);
    assert.equal(chatFailureRetryable({ kind: "error", error: new TypeError("fetch failed") }), true);
    assert.equal(chatFailureRetryable({ kind: "error", error: refusal("DEST_UNRESOLVED") }), true);
    for (const status of [500, 502, 503, 504, 429]) assert.equal(chatFailureRetryable({ kind: "response", status }), true, String(status));
  });

  it("does not retry success, redirects, other 4xx, policy refusals or unknown errors", () => {
    for (const status of [200, 204, 301, 302, 400, 401, 403, 404, 413]) {
      assert.equal(chatFailureRetryable({ kind: "response", status }), false, String(status));
    }
    for (const code of ["DEST_PRIVATE_WEBHOOK", "DEST_DENIED", "DEST_NOT_ALLOWED", "DEST_LOOPBACK", "DEST_BAD_URL"]) {
      assert.equal(chatFailureRetryable({ kind: "error", error: refusal(code) }), false, code);
    }
    assert.equal(chatFailureRetryable({ kind: "error", error: new Error("boom") }), false);
    assert.equal(chatFailureRetryable({ kind: "error", error: new TypeError("x is not a function") }), false);
    assert.equal(chatFailureRetryable({ kind: "error", error: undefined }), false);
  });
});

describe("withOneChatRetry", () => {
  it("sends once when the first try works", async () => {
    let calls = 0;
    const r = await withOneChatRetry(async () => ({ status: 200, n: ++calls }), (v) => v.status, { sleep: noSleep });
    assert.deepEqual(r, { value: { status: 200, n: 1 }, attempts: 1 });
  });

  it("sends a second time after a timeout and returns that answer", async () => {
    let calls = 0;
    const reasons: string[] = [];
    const waits: number[] = [];
    const r = await withOneChatRetry(
      async () => {
        calls += 1;
        if (calls === 1) throw abortError();
        return { status: 200 };
      },
      (v) => v.status,
      { sleep: async (ms) => void waits.push(ms), onRetry: (why) => reasons.push(why) },
    );
    assert.equal(calls, 2);
    assert.equal(r.attempts, 2);
    assert.deepEqual(waits, [2000]);
    assert.deepEqual(reasons, ["timeout"]);
  });

  it("tries at most twice: a second failure is the result", async () => {
    let calls = 0;
    await assert.rejects(
      withOneChatRetry(async () => {
        calls += 1;
        throw refusal("DEST_UNRESOLVED");
      }, () => 0, { sleep: noSleep }),
      /DEST_UNRESOLVED/,
    );
    assert.equal(calls, 2);

    let five = 0;
    const r = await withOneChatRetry(async () => ({ status: 503, n: ++five }), (v) => v.status, { sleep: noSleep });
    assert.equal(five, 2);
    assert.deepEqual(r, { value: { status: 503, n: 2 }, attempts: 2 });
  });

  it("never retries a policy refusal or a 4xx", async () => {
    let calls = 0;
    await assert.rejects(
      withOneChatRetry(async () => {
        calls += 1;
        throw refusal("DEST_PRIVATE_WEBHOOK");
      }, () => 0, { sleep: noSleep }),
      /DEST_PRIVATE_WEBHOOK/,
    );
    assert.equal(calls, 1);
    let c4 = 0;
    const r = await withOneChatRetry(async () => ({ status: 400, n: ++c4 }), (v) => v.status, { sleep: noSleep });
    assert.equal(r.attempts, 1);
    assert.equal(c4, 1);
  });

  it("with real fetch: a refused connection and a 503 are retried once", async () => {
    // A port nothing listens on: undici throws `TypeError: fetch failed`.
    const closed = http.createServer();
    await new Promise<void>((resolve) => closed.listen(0, "127.0.0.1", resolve));
    const deadPort = (closed.address() as AddressInfo).port;
    await new Promise<void>((resolve) => closed.close(() => resolve()));
    let tries = 0;
    await assert.rejects(
      withOneChatRetry(async () => {
        tries += 1;
        const res = await fetch(`http://127.0.0.1:${deadPort}/hook`, { method: "POST", body: "{}" });
        return res.status;
      }, (s) => s, { sleep: noSleep }),
      (err: any) => err?.name === "TypeError",
    );
    assert.equal(tries, 2);

    let hits = 0;
    const server = http.createServer((_req, res) => {
      hits += 1;
      res.statusCode = hits === 1 ? 503 : 200;
      res.end("ok");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const port = (server.address() as AddressInfo).port;
      const r = await withOneChatRetry(async () => (await fetch(`http://127.0.0.1:${port}/hook`, { method: "POST", body: "{}" })).status, (s) => s, { sleep: noSleep });
      assert.equal(r.value, 200);
      assert.equal(r.attempts, 2);
      assert.equal(hits, 2);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
