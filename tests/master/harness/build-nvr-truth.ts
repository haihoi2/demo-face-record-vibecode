/**
 * Turns exported NVR clips (export-nvr-clips.sh) into replayable sequences and
 * ground truth, so run-replay.sh works on real footage exactly as on the
 * scripted set:
 *
 *   FACE_MODEL_DIR=/models FACE_MIN_SIZE_PX=30 node --import tsx \
 *     tests/master/harness/build-nvr-truth.ts /clips/candidates.json /clips/nvr
 *
 * Writes into the nvr directory: entry-sequence.mp4 / exit-sequence.mp4
 * (clip, empty filler, clip, ... so the legacy 20 s grant cooldown never joins
 * two passages), entry-empty.mp4 / exit-empty.mp4, and clips.json.
 *
 * Labels: who comes from the legacy access log (WEAK - it is the system being
 * measured); when the detector sees more distinct usable faces than the log
 * named, the extra people are added as strangers (weak). firstUsableS is
 * MEASURED per identity: the first sampled frame (5 fps) with that clear face
 * >= 60 px, found with a larger detector input than production. Also writes
 * usable-areas.json: where usable faces appear per gate (gate-area suggestion).
 * Review and upgrade labels to "verified" by hand where possible.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cosineSimilarity, extractFaces } from "../../../src/server/faceEmbedding.ts";
import type { ClipTruth, GroundTruth, PersonTruth } from "../lib/groundTruth.ts";

const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
const SAMPLE_FPS = 5;
const MIN_PX = Number(process.env.FACE_MIN_SIZE_PX || 60);
/** Same person on the same camera scores 0.50-0.62 on this site; strangers <= 0.15. */
const SAME_PERSON_COSINE = 0.4;

interface Probe {
  durationS: number;
  fps: number;
  width: number;
  height: number;
  codec: string;
}

export function parseProbe(stderr: string): Probe | null {
  const dur = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr);
  const vid = /Video: (\w+)[^\n]*?, (\d{2,5})x(\d{2,5})[^\n]*?, (\d+(?:\.\d+)?) fps/.exec(stderr);
  if (!dur || !vid) return null;
  return {
    durationS: Number(dur[1]) * 3600 + Number(dur[2]) * 60 + Number(dur[3]),
    codec: vid[1],
    width: Number(vid[2]),
    height: Number(vid[3]),
    fps: Number(vid[4]),
  };
}

function probe(file: string): Probe {
  const r = spawnSync(FFMPEG, ["-hide_banner", "-i", file], { encoding: "utf8" });
  const p = parseProbe(r.stderr || "");
  if (!p) throw new Error(`cannot probe ${file}`);
  return p;
}

/** Splits an MJPEG byte stream into JPEG frames. */
function splitJpegs(buf: Buffer): Buffer[] {
  const out: Buffer[] = [];
  let start = -1;
  for (let i = 0; i < buf.length - 1; i++) {
    if (buf[i] === 0xff && buf[i + 1] === 0xd8 && start < 0) start = i;
    else if (buf[i] === 0xff && buf[i + 1] === 0xd9 && start >= 0) {
      out.push(buf.subarray(start, i + 2));
      start = -1;
      i++;
    }
  }
  return out;
}

export interface UsableScan {
  /** First usable moment per distinct face identity in the clip, seconds, ascending. */
  identityFirstUsableS: number[];
  maxUsableFaces: number;
  /** Usable face boxes as fractions of the frame [x1, y1, x2, y2] (no identity). */
  boxes: Array<[number, number, number, number]>;
}

/**
 * Usable (clear, >= 60 px) faces sampled at SAMPLE_FPS, grouped into
 * identities by cosine against each group's first embedding (in memory only,
 * never written). Gives a per-person first-usable time and a people count
 * that does not depend on what the legacy system logged.
 */
async function scanUsable(file: string, width: number, height: number): Promise<UsableScan> {
  // 4K frames are scanned at half size (same as detector input 1280 on the full
  // frame, 4x faster); sizes are converted back to source pixels for the 60 px
  // rule. Run with FACE_MIN_SIZE_PX=30 so the engine's own size check does not
  // pre-empt ours on the scaled frames; clear() then means pose only.
  const scale = width > 2000 ? 0.5 : 1;
  const w = Math.round(width * scale);
  const h = Math.round(height * scale);
  const r = spawnSync(FFMPEG, ["-hide_banner", "-loglevel", "error", "-i", file, "-an", "-vf", `fps=${SAMPLE_FPS},scale=${w}:${h}`, "-q:v", "3", "-f", "image2pipe", "-c:v", "mjpeg", "pipe:1"], {
    maxBuffer: 2 * 1024 * 1024 * 1024,
  });
  const frames = splitJpegs(r.stdout || Buffer.alloc(0));
  const groups: Array<{ ref: Float32Array; firstS: number }> = [];
  const boxes: UsableScan["boxes"] = [];
  let maxFaces = 0;
  for (const [i, jpeg] of frames.entries()) {
    const faces = await extractFaces(jpeg);
    const usable = faces.filter((f: any) => f.clear && Math.min(f.box[2] - f.box[0], f.box[3] - f.box[1]) / scale >= MIN_PX);
    maxFaces = Math.max(maxFaces, usable.length);
    for (const f of usable as any[]) {
      boxes.push([f.box[0] / w, f.box[1] / h, f.box[2] / w, f.box[3] / h]);
      const g = groups.find((x) => cosineSimilarity(x.ref, f.embedding) >= SAME_PERSON_COSINE);
      if (!g) groups.push({ ref: f.embedding, firstS: i / SAMPLE_FPS });
    }
  }
  return { identityFirstUsableS: groups.map((g) => g.firstS).sort((a, b) => a - b), maxUsableFaces: maxFaces, boxes };
}

/** Percentile box (fractions) covering where usable faces were seen: the gate-area suggestion. */
export function usableArea(boxes: UsableScan["boxes"], margin = 0.04) {
  if (boxes.length === 0) return null;
  const q = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))];
  const x1 = Math.max(0, q(boxes.map((b) => b[0]), 0.02) - margin);
  const y1 = Math.max(0, q(boxes.map((b) => b[1]), 0.02) - margin);
  const x2 = Math.min(1, q(boxes.map((b) => b[2]), 0.98) + margin);
  const y2 = Math.min(1, q(boxes.map((b) => b[3]), 0.98) + margin);
  const r4 = (v: number) => Math.round(v * 10000) / 10000;
  return { x: r4(x1), y: r4(y1), w: r4(x2 - x1), h: r4(y2 - y1), samples: boxes.length };
}

function concat(files: string[], out: string) {
  const list = out + ".txt";
  writeFileSync(list, files.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join("\n") + "\n", { mode: 0o600 });
  const r = spawnSync(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", list, "-map", "0:v", "-c", "copy", out]);
  if (r.status !== 0) throw new Error(`concat ${out}: ${String(r.stderr).slice(-300)}`);
  // Decode it once end to end: parameter-set changes between recordings show up here.
  const check = spawnSync(FFMPEG, ["-hide_banner", "-loglevel", "error", "-i", out, "-f", "null", "-"], { encoding: "utf8" });
  if ((check.stderr || "").trim()) console.warn(`[nvr-truth] decode warnings in ${out}: ${check.stderr.trim().slice(0, 300)}`);
}

async function main() {
  const candidatesPath = process.argv[2] || "/clips/candidates.json";
  const dir = process.argv[3] || "/clips/nvr";
  const { candidates } = JSON.parse(readFileSync(candidatesPath, "utf8"));
  const files = readdirSync(dir).filter((f) => /^\d{3}-(entry|exit)-\d+-\d{8}T\d{6}Z\.mp4$/.test(f)).sort();
  const clips: ClipTruth[] = [];
  const areas: Record<string, ReturnType<typeof usableArea>> = {};
  const now = new Date();
  for (const gateKey of ["entry", "exit"] as const) {
    const mine = files.filter((f) => f.includes(`-${gateKey}-`));
    const withPeople: Array<{ file: string; c: any; p: Probe }> = [];
    const empties: string[] = [];
    for (const f of mine) {
      const c = candidates[Number(f.slice(0, 3))];
      if (!c) continue;
      const p = probe(join(dir, f));
      if (c.outcome === "empty") empties.push(join(dir, f));
      else withPeople.push({ file: f, c, p });
    }
    if (withPeople.length === 0) continue;
    if (empties.length === 0) throw new Error(`${gateKey}: need at least one empty clip as filler`);
    const filler = empties[0];
    const fillerS = probe(filler).durationS;
    concat(empties, join(dir, `${gateKey}-empty.mp4`));

    const order: string[] = [];
    const passages: ClipTruth["passages"] = [];
    let t = 0;
    const allBoxes: UsableScan["boxes"] = [];
    for (const [i, { file, c, p }] of withPeople.entries()) {
      const scan = await scanUsable(join(dir, file), p.width, p.height);
      allBoxes.push(...scan.boxes);
      const times = scan.identityFirstUsableS;
      // People: the legacy log's employees + strangers, or more when the detector
      // saw more usable faces AT ONCE (conservative: identity clusters over-split
      // one person across poses, so they only order the first-usable times).
      const granted = c.grantedEmployeeIds as string[];
      const logged = granted.length + Number(c.deniedLogs || 0);
      const extra = Math.max(0, scan.maxUsableFaces - logged);
      // A person the log named but whose face was never usable keeps firstUsableS null.
      const usableSlots = Math.max(scan.maxUsableFaces, times.length ? 1 : 0);
      const at = (k: number) => (times.length && k < usableSlots ? t + (times[Math.min(k, times.length - 1)] ?? times[0]) : null);
      const people: PersonTruth[] = [];
      let k = 0;
      for (const emp of granted) people.push({ label: `e${people.length + 1}`, who: { employeeId: emp }, firstUsableS: at(k++), expected: "GRANTED", labelQuality: "weak" });
      for (let d = 0; d < Number(c.deniedLogs || 0) + extra; d++) {
        people.push({ label: `s${d + 1}`, who: "stranger", firstUsableS: at(k++), expected: "DENIED", labelQuality: "weak" });
      }
      passages.push({ id: `${file.replace(/\.mp4$/, "")}`, startS: t, endS: t + p.durationS, people, tags: [c.peopleBucket, c.outcome, c.light, `usable-max:${scan.maxUsableFaces}`, `usable-identities:${times.length}`, `logged:${logged}`] });
      order.push(join(dir, file));
      t += p.durationS;
      if (i < withPeople.length - 1) {
        passages.push({ id: `${gateKey}-filler-${i + 1}`, startS: t, endS: t + fillerS, people: [], tags: ["empty", "filler"] });
        order.push(filler);
        t += fillerS;
      }
      console.log(`[nvr-truth] ${file}: logged ${logged}, usable at once ${scan.maxUsableFaces}, identity clusters ${times.length}, first usable ${times[0] ?? "none"} s`);
    }
    areas[gateKey] = usableArea(allBoxes);
    concat(order, join(dir, `${gateKey}-sequence.mp4`));
    const p0 = withPeople[0].p;
    clips.push({
      id: `nvr-${gateKey}`,
      file: `${gateKey}-sequence.mp4`,
      gate: gateKey === "entry" ? "ENTRY" : "EXIT",
      source: "nvr",
      nvrChannel: withPeople[0].c.nvrChannel,
      durationS: t,
      fps: p0.fps,
      width: p0.width,
      height: p0.height,
      codec: p0.codec,
      passages,
    });
  }
  const doc: GroundTruth = {
    schemaVersion: 1,
    createdAt: now.toISOString(),
    deleteAfter: new Date(now.getTime() + 30 * 86_400_000).toISOString().slice(0, 10),
    clips,
  };
  const out = join(dir, "clips.json");
  if (existsSync(out)) console.warn(`[nvr-truth] overwriting ${out}`);
  writeFileSync(out, JSON.stringify(doc, null, 2), { mode: 0o600 });
  writeFileSync(join(dir, "usable-areas.json"), JSON.stringify(areas, null, 2), { mode: 0o600 });
  console.log(`[nvr-truth] usable-face areas (fractions): ${JSON.stringify(areas)}`);
  console.log(`[nvr-truth] ${clips.length} sequence(s), ${clips.reduce((n, c) => n + c.passages.filter((p) => p.people.length).length, 0)} passages -> ${out}`);
}

if (process.argv[1] && /build-nvr-truth\.ts$/.test(process.argv[1])) {
  main().catch((e) => {
    console.error(e?.stack || e);
    process.exit(1);
  });
}
