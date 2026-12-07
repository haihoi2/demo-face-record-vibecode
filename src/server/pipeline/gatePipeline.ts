/**
 * One gate's real-time pipeline (plan: docs/plans/2026-09-26-realtime-pipeline.md),
 * split over two threads (F11, rc1 sign-off):
 *
 *   MAIN THREAD (this class, the "host")
 *     FrameSource (always-open stream, newest frame only)
 *       -> motion gate (skip still scenes, but look at least every keepAliveMs)
 *       -> newest frame to the worker WHEN IT IS IDLE (RGB buffer transferred;
 *          never queued; superseded frames are counted as dropped)
 *     decision context (gallery + thresholds + engine state) pushed on start
 *     and whenever it changes (compared every contextRefreshMs)
 *     results -> onResult (shadow: report; live: act - decided by the caller)
 *
 *   PIPELINE WORKER (pipelineWorker.ts -> pipelineCore.ts)
 *     SCRFD -> size/pose/quality -> tracker plan -> ArcFace where asked
 *     -> tracker/decider -> ONE outcome per person; tick housekeeping.
 *
 * ONNX inference blocks the thread it runs on for ~0.4-0.6 s per call; on the
 * main thread it starved the FFmpeg pipe reader and its stale watchdog and
 * slowed HTTP and the legacy watcher. Here the main thread only copies frames
 * off the pipe and runs the cheap motion check.
 *
 * Fail closed: no context from the server -> no frame is sent; the worker also
 * refuses to decide without a context or with its own engine not loaded / on a
 * different model tag. A crashed or hung worker is logged, restarted with
 * back-off and surfaced in stats (lastError, worker.restarts); its open tracks
 * are lost (no outcome is invented for them). Never throws out of callbacks.
 */
import fs from "node:fs";
import path from "node:path";
import { Worker } from "node:worker_threads";

import { resolvePipelineRecognizer } from "../faceEmbedding";
import { MAX_PARKED_PER_OWNER, parkWorker, parkedWorkers } from "../workerPark";
import type { Frame, FrameSource, Gate, SourceState } from "./contracts";
import { assertGateId } from "./gateId";
import type { DecisionContext, TrackDecisionResult } from "./trackDecision";
import type { PipelineWorkerLike } from "./pipelineCore";
import type { TrackCounters } from "./tracker";
import {
  contextFingerprint,
  errText,
  fromWireResult,
  readTrackCounters,
  type HostToWorker,
  type WorkerStats,
  type WorkerToHost,
} from "./pipelineProtocol";

export type { PipelineEngine, PipelineWorkerLike } from "./pipelineCore";
export { createInProcessWorker } from "./pipelineCore";

export type PipelineWorkerState = "starting" | "running" | "restarting" | "stopped";

export interface PipelineStats {
  /** Frames the worker ran detection on. */
  framesProcessed: number;
  framesSkippedStill: number;
  /** Frames superseded while the worker was busy (or down): never queued. */
  framesDroppedBusy: number;
  /** Frames not sent because there was no decision context (fail closed). */
  framesSkippedNoContext: number;
  detections: number;
  embeddings: number;
  decisions: number;
  employees: number;
  strangers: number;
  insufficient: number;
  /** decidedAt - first usable (>= size floor, clear) frame, of the last decision that had one. */
  lastDecisionLatencyMs?: number;
  /** Duration of the last detect/track/embed pass in the worker. */
  lastLoopMs?: number;
  loopErrors: number;
  lastError?: string;
  contextOk: boolean;
  contextReason?: string;
  worker: {
    state: PipelineWorkerState;
    restarts: number;
    engineReady: boolean;
    modelTag?: string;
    /** Detector input geometry in use (PIPELINE_DETECT_INPUT -> resolved shape). */
    detectInput?: string;
    openTracks: number;
    /** Track and embedding totals since the worker started (reset by a worker restart). */
    tracks?: TrackCounters;
  };
}

export interface GatePipelineOptions {
  /** Gate id (src/server/gates.ts). Invalid, or different from `source.gate`: the constructor throws. */
  gate: Gate;
  source: FrameSource & { getState(): SourceState };
  /** Gallery + thresholds + engine state, rebuilt by the server; null while not usable. */
  context: () => DecisionContext | null;
  onResult: (result: TrackDecisionResult) => void;
  onError?: (message: string) => void;
  /** Worker factory; default: a real worker thread running pipelineWorker. Tests inject fakes. */
  createWorker?: () => PipelineWorkerLike;
  /** Ask the worker for a JPEG crop of each decision's best frame (live mode). Default false. */
  crops?: boolean;
  now?: () => number;
  /** Process at least one frame this often even without motion. Default 1000 ms. */
  keepAliveMs?: number;
  /** Track housekeeping in the worker (ends tracks when the stream goes quiet). Default 250 ms. */
  tickMs?: number;
  /** Rebuild the decision context this often; pushed to the worker only when changed. Default 5000 ms. */
  contextRefreshMs?: number;
  /** Worker stats period. Default 1000 ms. */
  statsMs?: number;
  /** A worker that has not answered a frame for this long is hung: restarted. Default 20000 ms. */
  frameTimeoutMs?: number;
  /** Worker restart back-off: first delay, doubling up to max. Defaults 1000 / 30000 ms. */
  restartBackoffInitialMs?: number;
  restartBackoffMaxMs?: number;
  /** A worker that ran this long resets the back-off. Default 60000 ms. */
  restartBackoffResetMs?: number;
  /** stop() waits this long for the worker's final outcomes before terminating it. Default 3000 ms. */
  stopTimeoutMs?: number;
}

type Resolved = Required<Omit<GatePipelineOptions, "onError" | "createWorker">> & Pick<GatePipelineOptions, "onError" | "createWorker">;

/**
 * Entry file of the pipeline worker, like faceWorkerPool#resolveFaceWorkerEntry:
 *   1. PIPELINE_WORKER_PATH (strict: a missing file throws);
 *   2. next to this module when `__dirname` exists (esbuild CJS bundle -> dist/pipelineWorker.cjs);
 *   3. relative to cwd for ESM under tsx: src/server/pipeline/pipelineWorker.ts, then dist/pipelineWorker.cjs.
 * The .ts source runs through the tsx loader the worker inherits via process.execArgv.
 */
export function resolvePipelineWorkerEntry(): string {
  const override = process.env.PIPELINE_WORKER_PATH?.trim();
  if (override) {
    const resolved = path.resolve(override);
    if (!fs.existsSync(resolved)) throw new Error(`PIPELINE_WORKER_PATH points at a missing file: ${resolved}`);
    return resolved;
  }
  const candidates: string[] = [];
  const moduleDir = typeof __dirname === "string" ? __dirname : null;
  if (moduleDir) {
    candidates.push(
      path.join(moduleDir, "pipelineWorker.cjs"),
      path.join(moduleDir, "pipelineWorker.js"),
      path.join(moduleDir, "pipelineWorker.ts"),
    );
  }
  const cwd = process.cwd();
  candidates.push(path.join(cwd, "src", "server", "pipeline", "pipelineWorker.ts"), path.join(cwd, "dist", "pipelineWorker.cjs"));
  for (const c of candidates) if (fs.existsSync(c)) return c;
  throw new Error(`Pipeline worker entry not found. Tried: ${candidates.join(", ")}. Run \`npm run build\` or set PIPELINE_WORKER_PATH.`);
}

/**
 * Worker environment: the main engine's settings (the worker reads the same
 * FACE_* variables), except for these pipeline-only overrides, which replace
 * the FACE_* value for the pipeline workers and leave the legacy engine (the
 * one that opens the door today) untouched:
 *   PIPELINE_ORT_THREADS      -> FACE_ORT_THREADS       (1-16; 1 = no ORT intra-op pool, no spinning threads)
 *   PIPELINE_DETECTOR_VARIANT -> FACE_DETECTOR_VARIANT  (fp32 | int8; the embedding model tag is unaffected)
 *   PIPELINE_DETECT_SIZE      -> FACE_DETECT_SIZE       (160-2560, multiple of 32; a wide gate area
 *                                                       letterboxed into 640 shrinks faces ~5x; ignored
 *                                                       with the STATIC INT8 detector, whose input is fixed at
 *                                                       640 - the dynamic export accepts any shape)
 *   PIPELINE_RECOGNIZER_MODEL /
 *   PIPELINE_RECOGNIZER_VARIANT -> FACE_RECOGNIZER_MODEL (resolvePipelineRecognizer; the worker's template
 *                                                       tag follows the file, so its gallery must carry
 *                                                       that tag or the worker fails closed)
 *   PIPELINE_DETECTOR_MODEL   -> FACE_DETECTOR_MODEL    (a detector FILE in FACE_MODEL_DIR, e.g. a dynamic-
 *                                                       shape INT8 export; the embedding tag is unaffected)
 *   PIPELINE_MIN_FACE_PX      -> FACE_MIN_SIZE_PX       (24-2000 source px; every gate's worker)
 *   PIPELINE_MIN_FACE_PX_BY_GATE -> FACE_MIN_SIZE_PX    (`<gate id>:<px>` pairs, comma separated, e.g.
 *                                                       `exit:60`; wins over PIPELINE_MIN_FACE_PX for the
 *                                                       named gate only - the exit camera's 40-60 px faces
 *                                                       give embeddings too weak to be evidence, the entry
 *                                                       strip needs 40. A malformed pair is ignored.)
 *   PIPELINE_DETECT_INPUT     (read by the worker itself, see detectInput.ts) additionally sets
 *                             FACE_ORT_LOG_LEVEL=3 for `auto` / `<W>x<H>` plans unless FACE_ORT_LOG_LEVEL
 *                             is set: det_10g's output metadata is baked for 640x640 and ORT would warn
 *                             nine times per frame at any other shape (logging only).
 * Invalid values are ignored (the FACE_* value stays).
 */
export function pipelineWorkerEnv(env: NodeJS.ProcessEnv = process.env, gate?: Gate): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = { ...env };
  const int = (name: string, min: number, max: number, step = 1): string | null => {
    const raw = String(env[name] ?? "").trim();
    const n = Number(raw);
    return raw !== "" && Number.isInteger(n) && n >= min && n <= max && n % step === 0 ? String(n) : null;
  };
  const threads = int("PIPELINE_ORT_THREADS", 1, 16);
  if (threads) out.FACE_ORT_THREADS = threads;
  // Pipeline-only face-size floor (source pixels) for tracking AND embedding
  // evidence in the worker; the door engine on the main thread keeps
  // FACE_MIN_SIZE_PX. Unset = the worker inherits the door engine's floor.
  // Entry diagnostic 2026-09-29: most faces in the 4K entry strip are < 60 px.
  const minFace = (gate !== undefined ? pipelineMinFacePxForGate(env.PIPELINE_MIN_FACE_PX_BY_GATE, gate) : null) ?? int("PIPELINE_MIN_FACE_PX", 24, 2000);
  if (minFace) out.FACE_MIN_SIZE_PX = minFace;
  const variant = String(env.PIPELINE_DETECTOR_VARIANT ?? "").trim().toLowerCase();
  if (variant === "fp32" || variant === "int8") out.FACE_DETECTOR_VARIANT = variant;
  // A file name only (no path separators), so the worker cannot be pointed outside FACE_MODEL_DIR.
  const model = String(env.PIPELINE_DETECTOR_MODEL ?? "").trim();
  if (/^[A-Za-z0-9._-]+\.onnx$/.test(model) && !model.startsWith(".")) out.FACE_DETECTOR_MODEL = model;
  const size = int("PIPELINE_DETECT_SIZE", 160, 2560, 32);
  // The shipped INT8 detector has a static 640x640 input: any other size fails
  // every detection (logged by faceEmbedding, returned as "no face").
  const int8 = String(out.FACE_DETECTOR_VARIANT ?? "").trim().toLowerCase() === "int8" && !String(out.FACE_DETECTOR_MODEL ?? "").trim();
  if (size && !(int8 && size !== "640")) out.FACE_DETECT_SIZE = size;
  const recognizer = resolvePipelineRecognizer(env);
  if (recognizer.source !== "default") out.FACE_RECOGNIZER_MODEL = recognizer.file;
  const input = String(env.PIPELINE_DETECT_INPUT ?? "").trim().toLowerCase();
  if ((input.startsWith("auto") || /^\d+x\d+$/.test(input)) && String(env.FACE_ORT_LOG_LEVEL ?? "").trim() === "") out.FACE_ORT_LOG_LEVEL = "3";
  return out;
}

/**
 * The floor PIPELINE_MIN_FACE_PX_BY_GATE names for `gate`, or null. Format:
 * `<gate id>:<px>` pairs separated by commas (`exit:60,side-door:48`); px is an
 * integer 24-2000 like PIPELINE_MIN_FACE_PX. A malformed pair is skipped; when a
 * gate appears twice the last valid pair wins.
 */
export function pipelineMinFacePxForGate(raw: unknown, gate: Gate): string | null {
  let found: string | null = null;
  for (const part of String(raw ?? "").split(",")) {
    const m = /^\s*([a-z][a-z0-9-]{1,31})\s*:\s*(\d{1,4})\s*$/.exec(part);
    if (!m || m[1] !== gate) continue;
    const n = Number(m[2]);
    if (n >= 24 && n <= 2000) found = String(n);
  }
  return found;
}

/** Thread name of a gate's worker: `pipeline-<gate id>` (pipeline-entry, pipeline-exit, pipeline-side-door). */
export function pipelineWorkerName(gate: Gate): string {
  return `pipeline-${assertGateId(gate, "pipeline worker name")}`;
}

function createDefaultWorker(gate: Gate): PipelineWorkerLike {
  return new Worker(resolvePipelineWorkerEntry(), { name: pipelineWorkerName(gate), env: pipelineWorkerEnv(process.env, gate) }) as unknown as PipelineWorkerLike;
}

/** The frame and the buffer to transfer: its own backing store, or a copy when that is shared/pooled. */
function transferable(frame: Frame): { frame: Frame; transfer: ArrayBuffer[] } {
  const rgb = frame.rgb;
  const buf = rgb.buffer;
  if (buf instanceof ArrayBuffer && rgb.byteOffset === 0 && rgb.byteLength === buf.byteLength) {
    return { frame, transfer: [buf] };
  }
  const copy = new Uint8Array(rgb.byteLength);
  copy.set(rgb);
  return { frame: { ...frame, rgb: copy }, transfer: [copy.buffer] };
}

export class GatePipeline {
  readonly gate: Gate;
  private readonly opts: Resolved;
  private running = false;
  private worker: PipelineWorkerLike | null = null;
  /** Bumped per worker, so events of a replaced worker are ignored. */
  private workerGen = 0;
  private workerState: PipelineWorkerState = "stopped";
  private workerStartedAt = 0;
  private restartAttempt = 0;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private contextTimer: ReturnType<typeof setInterval> | null = null;
  private watchdog: ReturnType<typeof setInterval> | null = null;
  private busy = false;
  private busySince = 0;
  /** A frame arrived while busy/down and waits as source.latest(). */
  private framePending = false;
  private lastOffered: Frame | null = null;
  private lastSentAt = Number.NEGATIVE_INFINITY;
  private context: DecisionContext | null = null;
  private contextKey = "";
  private contextVersion = 0;
  private workerStats: WorkerStats | null = null;
  private stopWaiter: (() => void) | null = null;
  /** A restart held back until a parked (busy) worker of this gate is gone. */
  private restartDeferred = false;
  private readonly frameListener = () => this.onSourceFrame();
  private listening = false;
  private readonly s = {
    framesProcessed: 0,
    framesSkippedStill: 0,
    framesDroppedBusy: 0,
    framesSkippedNoContext: 0,
    detections: 0,
    embeddings: 0,
    decisions: 0,
    employees: 0,
    strangers: 0,
    insufficient: 0,
    loopErrors: 0,
    restarts: 0,
    lastDecisionLatencyMs: undefined as number | undefined,
    lastLoopMs: undefined as number | undefined,
    lastError: undefined as string | undefined,
  };

  constructor(opts: GatePipelineOptions) {
    this.gate = assertGateId(opts?.gate, "pipeline gate");
    // A source of another gate would feed frames every tracker rejects (wrong-gate).
    if (opts.source && opts.source.gate !== this.gate) {
      throw new TypeError(`pipeline gate ${JSON.stringify(this.gate)}: source belongs to another gate`);
    }
    this.opts = {
      keepAliveMs: 1000,
      tickMs: 250,
      contextRefreshMs: 5000,
      statsMs: 1000,
      frameTimeoutMs: 20_000,
      restartBackoffInitialMs: 1000,
      restartBackoffMaxMs: 30_000,
      restartBackoffResetMs: 60_000,
      stopTimeoutMs: 3000,
      crops: false,
      now: Date.now,
      ...opts,
    } as Resolved;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.refreshContext(true);
    this.spawnWorker();
    if (!this.listening) {
      this.opts.source.on("frame", this.frameListener);
      this.listening = true;
    }
    this.opts.source.start();
    this.contextTimer = setInterval(() => this.refreshContext(false), this.opts.contextRefreshMs);
    (this.contextTimer as any).unref?.();
    const wdMs = Math.max(20, Math.min(1000, Math.floor(this.opts.frameTimeoutMs / 4)));
    this.watchdog = setInterval(() => this.checkHung(), wdMs);
    (this.watchdog as any).unref?.();
  }

  /** Stops the source; the worker ends open tracks (their outcomes are still reported), then exits. */
  async stop(): Promise<void> {
    if (!this.running) return;
    this.running = false;
    if (this.contextTimer) clearInterval(this.contextTimer);
    if (this.watchdog) clearInterval(this.watchdog);
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.contextTimer = null;
    this.watchdog = null;
    this.restartTimer = null;
    try {
      this.opts.source.stop();
    } catch {}
    this.restartDeferred = false;
    const worker = this.worker;
    let stoppedInTime = !worker || this.workerState !== "running";
    if (worker && this.workerState === "running") {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, this.opts.stopTimeoutMs);
        this.stopWaiter = () => {
          clearTimeout(timer);
          stoppedInTime = true;
          resolve();
        };
        if (!this.post({ type: "stop" })) this.stopWaiter();
      });
    }
    this.stopWaiter = null;
    this.workerGen += 1; // ignore anything the worker still says
    this.worker = null;
    this.workerState = "stopped";
    this.busy = false;
    if (worker && !stoppedInTime) {
      // Still inside a frame: terminating now could abort the process (Napi::Error). Stop was already asked.
      parkWorker(this.parkOwner(), worker, { sendStop: false });
    } else if (worker) {
      try {
        await Promise.resolve(worker.terminate()).catch(() => undefined);
      } catch {}
    }
  }

  stats(): PipelineStats {
    const w = this.workerStats;
    const tracks = readTrackCounters(w?.tracks);
    let contextOk = false;
    let contextReason: string | undefined;
    if (!this.context) {
      contextReason = "no decision context (engine or gallery not ready)";
    } else if (this.workerState !== "running") {
      contextReason = `pipeline worker ${this.workerState}`;
    } else if (!w) {
      contextReason = "pipeline worker starting";
    } else if (w.contextOk) {
      contextOk = true;
    } else {
      contextReason = w.contextReason || (w.engineReady ? "context refused by the pipeline worker" : "pipeline worker: face engine not ready");
    }
    return {
      framesProcessed: this.s.framesProcessed,
      framesSkippedStill: this.s.framesSkippedStill,
      framesDroppedBusy: this.s.framesDroppedBusy,
      framesSkippedNoContext: this.s.framesSkippedNoContext,
      detections: this.s.detections,
      embeddings: this.s.embeddings,
      decisions: this.s.decisions,
      employees: this.s.employees,
      strangers: this.s.strangers,
      insufficient: this.s.insufficient,
      ...(this.s.lastDecisionLatencyMs !== undefined ? { lastDecisionLatencyMs: this.s.lastDecisionLatencyMs } : {}),
      ...(this.s.lastLoopMs !== undefined ? { lastLoopMs: this.s.lastLoopMs } : {}),
      loopErrors: this.s.loopErrors,
      ...(this.s.lastError ? { lastError: this.s.lastError } : {}),
      contextOk,
      ...(contextReason ? { contextReason } : {}),
      worker: {
        state: this.workerState,
        restarts: this.s.restarts,
        engineReady: Boolean(w?.engineReady),
        ...(w?.modelTag ? { modelTag: w.modelTag } : {}),
        ...(w?.detectInput ? { detectInput: w.detectInput } : {}),
        openTracks: w?.openTracks ?? 0,
        ...(tracks ? { tracks } : {}),
      },
    };
  }

  sourceState(): SourceState {
    return this.opts.source.getState();
  }

  // ---- worker lifecycle -------------------------------------------------------

  private spawnWorker(): void {
    if (!this.running) return;
    this.workerGen += 1;
    const gen = this.workerGen;
    this.workerStats = null;
    this.busy = false;
    this.workerState = "starting";
    let worker: PipelineWorkerLike;
    try {
      worker = this.opts.createWorker ? this.opts.createWorker() : createDefaultWorker(this.gate);
    } catch (e) {
      this.workerDown(gen, `pipeline worker could not start: ${errText(e)}`);
      return;
    }
    this.worker = worker;
    this.workerStartedAt = this.opts.now();
    worker.on("message", (msg: WorkerToHost) => {
      if (gen === this.workerGen) this.onWorkerMessage(msg);
    });
    worker.on("error", (err: Error) => {
      if (gen === this.workerGen) this.workerDown(gen, `pipeline worker crashed: ${errText(err)}`);
    });
    worker.on("exit", (code: number) => {
      if (gen === this.workerGen) this.workerDown(gen, `pipeline worker exited (code ${code})`);
    });
    this.workerState = "running";
    this.post({ type: "init", gate: this.gate, crops: this.opts.crops === true, tickMs: this.opts.tickMs, statsMs: this.opts.statsMs });
    this.contextVersion += 1;
    this.post({ type: "context", version: this.contextVersion, context: this.context });
    this.pump();
  }

  private parkOwner(): string {
    return `pipeline:${this.gate}`;
  }

  /**
   * `busy`: the worker may still be inside a native call (frame watchdog). It is
   * parked (asked to stop, terminated after `stopped`) instead of terminated.
   * A dead worker (error/exit/could not start) is terminated as before.
   */
  private workerDown(gen: number, reason: string, busy = false): void {
    if (gen !== this.workerGen) return;
    this.workerGen += 1; // later events of this worker are ignored
    const worker = this.worker;
    this.worker = null;
    this.busy = false;
    this.workerStats = null;
    if (busy && worker) {
      parkWorker(this.parkOwner(), worker, { sendStop: true, onReleased: () => this.onParkedReleased() });
    } else {
      try {
        void Promise.resolve(worker?.terminate()).catch(() => undefined);
      } catch {}
    }
    if (!this.running) {
      this.workerState = "stopped";
      this.stopWaiter?.();
      return;
    }
    if (parkedWorkers(this.parkOwner()) > MAX_PARKED_PER_OWNER) {
      this.restartDeferred = true;
      this.workerState = "restarting";
      this.fail(`${reason}; ${parkedWorkers(this.parkOwner())} workers still busy, restart waits for one to finish`);
      return;
    }
    this.scheduleRestart(reason);
  }

  private onParkedReleased(): void {
    if (!this.restartDeferred || !this.running || this.worker || this.restartTimer) return;
    if (parkedWorkers(this.parkOwner()) > MAX_PARKED_PER_OWNER) return;
    this.restartDeferred = false;
    this.scheduleRestart("a parked pipeline worker finished");
  }

  private scheduleRestart(reason: string): void {
    this.s.restarts += 1;
    if (this.workerStartedAt && this.opts.now() - this.workerStartedAt >= this.opts.restartBackoffResetMs) this.restartAttempt = 0;
    const delay = Math.min(this.opts.restartBackoffMaxMs, this.opts.restartBackoffInitialMs * 2 ** Math.min(this.restartAttempt, 30));
    this.restartAttempt += 1;
    this.workerState = "restarting";
    this.fail(`${reason}; restart ${this.s.restarts} in ${Math.round(delay / 100) / 10} s`);
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      this.spawnWorker();
    }, delay);
    (this.restartTimer as any).unref?.();
  }

  private checkHung(): void {
    if (!this.running || !this.busy) return;
    const waited = this.opts.now() - this.busySince;
    if (waited > this.opts.frameTimeoutMs) this.workerDown(this.workerGen, `pipeline worker did not answer a frame in ${waited} ms`, true);
  }

  private post(msg: HostToWorker, transfer?: ArrayBuffer[]): boolean {
    const worker = this.worker;
    if (!worker) return false;
    try {
      worker.postMessage(msg, transfer);
      return true;
    } catch (e) {
      this.fail(`post ${msg.type}: ${errText(e)}`);
      return false;
    }
  }

  private onWorkerMessage(msg: WorkerToHost): void {
    try {
      switch (msg?.type) {
        case "frame-done":
          this.busy = false;
          if (msg.processed) {
            this.s.framesProcessed += 1;
            this.s.lastLoopMs = msg.loopMs;
          }
          this.s.detections += Number(msg.detections) || 0;
          this.s.embeddings += Number(msg.embeddings) || 0;
          if (msg.error) this.fail(msg.error);
          this.pump();
          break;
        case "results":
          for (const w of msg.results || []) {
            // Only this gate's outcomes leave the pipeline; anything else is a worker bug.
            if (w?.outcome?.gate !== this.gate) {
              this.fail(`worker result for another gate dropped (${JSON.stringify(String(w?.outcome?.gate).slice(0, 40))})`);
              continue;
            }
            this.emit(fromWireResult(w));
          }
          break;
        case "stats":
          this.workerStats = msg.stats;
          break;
        case "error":
          this.fail(String(msg.message || "worker error"));
          break;
        case "stopped":
          this.stopWaiter?.();
          break;
      }
    } catch (e) {
      this.fail(`worker message: ${errText(e)}`);
    }
  }

  // ---- context --------------------------------------------------------------

  /** Rebuilds the context from the server; pushes it to the worker only when it changed. */
  private refreshContext(force: boolean): void {
    let ctx: DecisionContext | null = null;
    try {
      ctx = this.opts.context();
    } catch (e) {
      this.fail(`context: ${errText(e)}`);
      ctx = null;
    }
    let key: string;
    try {
      key = contextFingerprint(ctx);
    } catch {
      key = `unhashable-${this.opts.now()}`;
    }
    this.context = ctx;
    if (!force && key === this.contextKey) return;
    this.contextKey = key;
    this.contextVersion += 1;
    this.post({ type: "context", version: this.contextVersion, context: ctx });
  }

  // ---- frames ---------------------------------------------------------------

  private onSourceFrame(): void {
    if (!this.running) return;
    if (this.busy || this.workerState !== "running") {
      // The frame already waiting (if any) is superseded by this one.
      if (this.framePending) this.s.framesDroppedBusy += 1;
      this.framePending = true;
      return;
    }
    this.pump();
  }

  /** Sends the newest frame if the worker is idle. Never queues. */
  private pump(): void {
    if (!this.running || this.busy || this.workerState !== "running" || !this.worker) return;
    const hadPending = this.framePending;
    this.framePending = false;
    let frame: Frame | null = null;
    try {
      frame = this.opts.source.latest();
    } catch {}
    if (!frame || frame === this.lastOffered) {
      // The waiting frame went stale before the worker was free.
      if (hadPending && !frame) this.s.framesDroppedBusy += 1;
      return;
    }
    this.lastOffered = frame;
    const now = this.opts.now();
    let moving = true;
    try {
      moving = this.opts.source.motion ? this.opts.source.motion(frame) : true;
    } catch {}
    if (!moving && now - this.lastSentAt < this.opts.keepAliveMs) {
      this.s.framesSkippedStill += 1;
      return;
    }
    if (!this.context) {
      this.s.framesSkippedNoContext += 1;
      return;
    }
    let msg: { frame: Frame; transfer: ArrayBuffer[] };
    try {
      msg = transferable(frame);
    } catch (e) {
      this.fail(`frame ${frame.seq}: ${errText(e)}`);
      return;
    }
    this.busy = true;
    this.busySince = now;
    this.lastSentAt = now;
    if (!this.post({ type: "frame", frame: msg.frame }, msg.transfer)) this.busy = false;
  }

  // ---- results --------------------------------------------------------------

  private emit(r: TrackDecisionResult): void {
    this.s.decisions += 1;
    if (r.outcome.kind === "employee") this.s.employees += 1;
    else if (r.outcome.kind === "stranger") this.s.strangers += 1;
    else this.s.insufficient += 1;
    const firstUsable = r.shadow?.firstUsableAtMs;
    if (r.outcome.kind !== "insufficient" && typeof firstUsable === "number") {
      this.s.lastDecisionLatencyMs = Math.max(0, r.shadow.decidedAtMs - firstUsable);
    }
    try {
      this.opts.onResult(r);
    } catch (e) {
      this.fail(`onResult: ${errText(e)}`);
    }
  }

  private fail(message: string): void {
    this.s.loopErrors += 1;
    this.s.lastError = message.slice(0, 300);
    try {
      this.opts.onError?.(this.s.lastError);
    } catch {}
  }
}
