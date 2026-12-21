/**
 * One retry for a chat message (webhook POST) that failed for a reason that
 * usually passes by itself: the 7 s timeout, a network error, a name that did
 * not resolve this time, or a 5xx / 429 answer.
 *
 * Why: 18/12 and 20/12/2026 three attendance and stranger messages were lost
 * to one timeout or one failed DNS lookup each; the access rows were saved but
 * nobody saw the message (Taiga #598 c8).
 *
 * Not retried: a destination the policy refuses (blocked, private, not on the
 * allow-list), a redirect, and any other 4xx: sending again gives the same
 * answer. A timed-out POST may have reached the chat server, so a retry can
 * show the message twice; for chat that is preferred over losing it.
 */

export type ChatAttemptOutcome =
  | { kind: "response"; status: number }
  | { kind: "error"; error: unknown };

/** Refusal codes that may change on the next try (a DNS blip). */
const TRANSIENT_REFUSALS = new Set(["DEST_UNRESOLVED"]);

export function chatFailureRetryable(outcome: ChatAttemptOutcome): boolean {
  if (outcome.kind === "response") {
    return outcome.status === 429 || (outcome.status >= 500 && outcome.status <= 599);
  }
  const err = outcome.error as { name?: unknown; code?: unknown; message?: unknown } | null | undefined;
  const code = typeof err?.code === "string" ? err.code : "";
  if (code) {
    if (TRANSIENT_REFUSALS.has(code)) return true;
    // Other refusal codes from the destination guard are policy: final.
    if (code.startsWith("DEST_")) return false;
  }
  const name = typeof err?.name === "string" ? err.name : "";
  if (name === "AbortError" || name === "TimeoutError") return true;
  // undici: `TypeError: fetch failed` (ECONNRESET, ECONNREFUSED, ETIMEDOUT, EAI_AGAIN ...).
  if (name === "TypeError" && /fetch failed/i.test(String(err?.message ?? ""))) return true;
  return false;
}

export interface RetryOnceOptions {
  /** Wait before the second try. Default 2000 ms. */
  delayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  /** Called once before the second try, with a short reason (no URL). */
  onRetry?: (reason: string) => void;
}

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    (t as { unref?: () => void }).unref?.();
  });

function shortReason(outcome: ChatAttemptOutcome): string {
  if (outcome.kind === "response") return `HTTP ${outcome.status}`;
  const err = outcome.error as { code?: unknown; name?: unknown; message?: unknown } | null | undefined;
  if (typeof err?.code === "string" && err.code) return err.code;
  if (typeof err?.name === "string" && err.name === "AbortError") return "timeout";
  return typeof err?.name === "string" && err.name ? err.name : "error";
}

/**
 * Runs `attempt` and, when its result is retryable, once more after a short
 * wait. Returns the last attempt's value or rethrows its error, plus the
 * number of tries.
 */
export async function withOneChatRetry<T>(
  attempt: () => Promise<T>,
  statusOf: (value: T) => number,
  opts: RetryOnceOptions = {},
): Promise<{ value: T; attempts: number }> {
  const sleep = opts.sleep ?? defaultSleep;
  const delayMs = opts.delayMs ?? 2000;
  let first: ChatAttemptOutcome;
  let value: T | undefined;
  try {
    value = await attempt();
    first = { kind: "response", status: statusOf(value) };
  } catch (error) {
    first = { kind: "error", error };
  }
  if (!chatFailureRetryable(first)) {
    if (first.kind === "error") throw first.error;
    return { value: value as T, attempts: 1 };
  }
  opts.onRetry?.(shortReason(first));
  await sleep(delayMs);
  return { value: await attempt(), attempts: 2 };
}
