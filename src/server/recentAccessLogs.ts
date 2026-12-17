/**
 * The server's in-memory list of recent access events (Taiga #598).
 *
 * It exists only to pair a real-time passage with a door-engine row and to
 * avoid a second attendance row; both look at no more than the newest
 * RECENT_ACCESS_LOG_MAX rows and never at the picture. It used to hold every
 * event since start WITH its ~0.6 MB base64 snapshot: about 370 MB of heap a
 * day on the live gateway, and a heap-limit crash after 11 days (19/11/2026).
 *
 * Pictures, embeddings and the full history live in the database.
 */
export const RECENT_ACCESS_LOG_MAX = 500;

type Heavy = { photoSnapshot: string; faceEmbedding?: unknown };

/** The row without the picture and the embedding; the caller's object is not touched. */
export function withoutHeavyFields<T extends Heavy>(log: T): T {
  const light: T = { ...log, photoSnapshot: "" };
  delete light.faceEmbedding;
  return light;
}

/** Adds one event to the front of `recent` (newest first), in place, and drops the rows past `max`. */
export function rememberAccessLog<T extends Heavy>(recent: T[], log: T, max = RECENT_ACCESS_LOG_MAX): void {
  recent.unshift(withoutHeavyFields(log));
  if (recent.length > max) recent.length = max;
}

/** The list for a (re)load from the store: the newest `max` rows, without pictures or embeddings. */
export function recentAccessLogsFrom<T extends Heavy>(stored: readonly T[], max = RECENT_ACCESS_LOG_MAX): T[] {
  return stored.slice(0, max).map((log) => withoutHeavyFields(log));
}
