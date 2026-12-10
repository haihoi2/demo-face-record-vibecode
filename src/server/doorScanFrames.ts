/**
 * Observe a door scan's own frames with a bounded number in flight (Taiga #605).
 *
 * The exit gate scans 2 frames per stream and used to send them to the face
 * extraction pool one after the other, so a scan took twice one frame's time
 * even with an idle worker. The frames are independent pictures: with
 * `concurrency` 2 both are looked at together. Results come back index-aligned
 * with `items`, so frame numbers, the order of observations and the stored
 * picture are exactly what the serial loop produced. `concurrency` 1 is the old
 * serial behaviour.
 */
export async function observeFramesBounded<T, R>(
  items: readonly T[],
  observe: (item: T, index: number) => Promise<R>,
  concurrency: number,
): Promise<R[]> {
  const limit = Math.max(1, Math.floor(Number.isFinite(concurrency) ? concurrency : 1));
  const results = new Array<R>(items.length);
  let next = 0;
  const lane = async (): Promise<void> => {
    while (next < items.length) {
      const i = next++;
      results[i] = await observe(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
  return results;
}
