/**
 * Retire a worker thread that may still be inside a native onnxruntime call.
 *
 * worker.terminate() while an ORT run is in flight makes the addon throw
 * Napi::Error with no JS frame to catch it; std::terminate then aborts the
 * whole gateway (06/12/2026 15:34Z, face extraction pool). The pipeline and
 * presence workers serialise frames, ticks and `stop` on one chain and post
 * `stopped` only when that chain is idle, so the safe way out is: ask it to
 * stop, and terminate it only after it says `stopped` (or forget it if it
 * exits by itself). Until then it is "parked" and counted per owner, so the
 * caller can hold back a restart instead of piling up threads with their own
 * models in memory.
 */

export interface ParkableWorker {
  postMessage(msg: any, transfer?: any): void;
  on(event: "message", listener: (msg: any) => void): unknown;
  on(event: "error", listener: (err: Error) => void): unknown;
  on(event: "exit", listener: (code: number) => void): unknown;
  terminate(): Promise<number> | void;
}

/** One parked worker per owner (a pipeline, or one presence model slot) is allowed before restarts wait. */
export const MAX_PARKED_PER_OWNER = 1;

const parked = new Map<string, Set<ParkableWorker>>();

/** Parked workers of one owner, or of every owner. */
export function parkedWorkers(owner?: string): number {
  if (owner !== undefined) return parked.get(owner)?.size ?? 0;
  let n = 0;
  for (const s of parked.values()) n += s.size;
  return n;
}

export interface ParkOptions {
  /** Post {type:"stop"} now (false when the caller already sent it). */
  sendStop: boolean;
  /** Called once when the worker is gone (terminated after `stopped`, or exited). */
  onReleased?: () => void;
}

export function parkWorker(owner: string, worker: ParkableWorker, opts: ParkOptions): void {
  let set = parked.get(owner);
  if (!set) parked.set(owner, (set = new Set()));
  if (set.has(worker)) return;
  set.add(worker);
  let done = false;
  const release = (terminate: boolean) => {
    if (done) return;
    done = true;
    const s = parked.get(owner);
    s?.delete(worker);
    if (s && s.size === 0) parked.delete(owner);
    if (terminate) {
      try {
        void Promise.resolve(worker.terminate()).catch(() => undefined);
      } catch {}
    }
    try {
      opts.onReleased?.();
    } catch {}
  };
  // `stopped` is posted after the worker's chain went idle: no native call left, terminate is safe.
  worker.on("message", (msg: any) => {
    if (msg && typeof msg === "object" && msg.type === "stopped") release(true);
  });
  worker.on("exit", () => release(false));
  worker.on("error", () => undefined);
  if (opts.sendStop) {
    try {
      worker.postMessage({ type: "stop" });
    } catch {
      // The port is closed: the thread is already gone or going.
      release(false);
    }
  }
}

/** Test seam. */
export function resetParkedWorkers(): void {
  parked.clear();
}
