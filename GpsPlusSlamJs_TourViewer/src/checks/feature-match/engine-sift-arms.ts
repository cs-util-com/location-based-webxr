/**
 * The engine SIFT arms of the photo test: SIFT with the tracking engine's
 * settings (contrast scale 1, first octave 0, up to 2000 keypoints) on
 * each captured pair, matched three ways:
 *
 * - mutual nearest neighbour with the ratio test 0.8, at 480 and 640 px;
 * - LightGlue (all keypoints in) at 640 px, matches kept above score 0.1
 *   and 0.2;
 * - the same LightGlue arms on a CLAHE front end (tiles 8, clip 2).
 *
 * Every arm's matches go through one geometric check (essential matrix
 * by sampled 8-point fits), and every stage is timed per pair (`StageTiming`). sift.js and
 * geometry.js (Splat.js, MIT) are imported at run time from a pinned
 * commit; the model loads once per worker (`loadEngine`), from the Cache
 * API when a checked copy is there.
 *
 * @see engine-sift-arms.ts.md
 */
import { lowerMedian } from "gps-plus-slam-app-framework/utils/median";

import {
  resizeFrame,
  sizeForLongEdge,
  toGrayBytes,
  type Frame,
} from "./bench-image";
import {
  errorText,
  summarizeResources,
  type DownloadRecord,
  type LoadDeps,
} from "./bench-net";
import type {
  LoadTiming,
  MethodResult,
  Points,
  SizeResult,
  StageTiming,
} from "./bench-run";
import { summarize } from "./bench-stats";
import { CLAHE_T8C2, claheGrey, claheName } from "./clahe";
import type { AlikedBackend } from "./method-aliked";
import { SIFT_URL } from "./method-sift";
import {
  loadSiftLightGlueModel,
  runSiftLightGlue,
  type LightGlueOutput,
  type SiftLightGlueModel,
} from "./method-sift-lightglue";
import {
  lightGlueSiftFrame,
  type LightGlueSiftFrame,
  type SiftKeypoints,
} from "./sift-lightglue-io";

/** geometry.js at the same pinned commit as sift.js; it has no imports. */
export const GEOMETRY_URL =
  "https://cdn.jsdelivr.net/gh/arrival-space/splat.js@a84620c05f210a304b2d8de1d5c9f19d3657126f/src/sfm/geometry.js";

/** Long edges of the nearest neighbour arm. */
const ENGINE_NN_EDGES: readonly number[] = [480, 640];
/** The long edge of the LightGlue arms. */
const ENGINE_LG_EDGE = 640;
/** The keypoint cap given to sift.js; orientation duplicates come on top. */
const ENGINE_MAX_FEATURES = 2000;
/** Lowe's ratio on L2 distances, both ways. */
const ENGINE_RATIO = 0.8;
/** LightGlue matches are kept when their score is above the bar. */
const SCORE_BARS: readonly number[] = [0.1, 0.2];

/**
 * The geometric check's parameters. Photos carry no intrinsics, so the
 * focal length is assumed (0.75 x the long edge, a typical phone main
 * camera's field of view); a wrong focal length moves the threshold in
 * pixels, not which matches agree.
 */
export const VERIFY = {
  focalPerLongEdge: 0.75,
  thresholdPx: 1,
  maxIters: 2000,
  seed: 1,
} as const;

/** Kept-runner ids and every arm's id start with this. */
export const ENGINE_ID_PREFIX = "engine-sift-";

/** The id the loaded engine is kept under in the worker, per backend. */
export const engineKeepId = (backend: AlikedBackend): string =>
  `${ENGINE_ID_PREFIX}${backend}`;

const DIM = 128;

/** sift.js `detectSift` with its octave and peak arguments. */
type DetectSift = (
  gray: Float32Array,
  width: number,
  height: number,
  maxFeatures: number,
  firstOctave: number,
  peakScale: number,
) => SiftKeypoints;

/** What geometry.js `ransacE` writes into its stats argument. */
interface RansacStats {
  iters?: number;
}

/** geometry.js `ransacE`: points as `[x, y]` in normalized units. */
export type RansacE = (
  x1s: number[][],
  x2s: number[][],
  thresh: number,
  rng: () => number,
  maxIters: number,
  stats: RansacStats,
) => { readonly inliers: readonly number[] } | null;

/** The run-time imported functions the arms use. */
export interface EngineTools {
  readonly detect: DetectSift;
  readonly ransacE: RansacE;
  readonly makeRng: (seed: number) => () => number;
}

function exported(mod: unknown, name: string, file: string): unknown {
  const fn =
    typeof mod === "object" && mod !== null
      ? (mod as Record<string, unknown>)[name]
      : undefined;
  if (typeof fn !== "function") {
    throw new Error(`${file}: no ${name} export`);
  }
  return fn;
}

/** The functions from the two modules, or an error naming what is missing. */
export function engineToolsOf(sift: unknown, geometry: unknown): EngineTools {
  return {
    detect: exported(sift, "detectSift", "sift.js") as DetectSift,
    ransacE: exported(geometry, "ransacE", "geometry.js") as RansacE,
    makeRng: exported(geometry, "makeRng", "geometry.js") as (
      seed: number,
    ) => () => number,
  };
}

/**
 * Mutual nearest pairs of byte descriptors that pass the ratio test both
 * ways (best distance below `ratio` x the second best, on L2), flat
 * `[ia, ib, ...]` in A's order. A frame with one keypoint has no second
 * best: the test passes.
 *
 * @throws RangeError when a buffer is shorter than its count x `dim`.
 */
export function ratioMatches(
  a: Uint8Array,
  nA: number,
  b: Uint8Array,
  nB: number,
  ratio: number = ENGINE_RATIO,
  dim: number = DIM,
): Int32Array {
  if (a.length < nA * dim || b.length < nB * dim) {
    throw new RangeError(
      `descriptor buffers too short: ${String(a.length)}/${String(nA * dim)}, ${String(b.length)}/${String(nB * dim)}`,
    );
  }
  const bestB = new Int32Array(nA).fill(-1);
  const d1A = new Float64Array(nA).fill(Infinity);
  const d2A = new Float64Array(nA).fill(Infinity);
  const bestA = new Int32Array(nB).fill(-1);
  const d1B = new Float64Array(nB).fill(Infinity);
  const d2B = new Float64Array(nB).fill(Infinity);
  for (let ia = 0; ia < nA; ia++) {
    const oa = ia * dim;
    for (let ib = 0; ib < nB; ib++) {
      const ob = ib * dim;
      let d = 0;
      for (let k = 0; k < dim; k++) {
        const t = a[oa + k]! - b[ob + k]!;
        d += t * t;
      }
      if (d < d1A[ia]!) {
        d2A[ia] = d1A[ia]!;
        d1A[ia] = d;
        bestB[ia] = ib;
      } else if (d < d2A[ia]!) {
        d2A[ia] = d;
      }
      if (d < d1B[ib]!) {
        d2B[ib] = d1B[ib]!;
        d1B[ib] = d;
        bestA[ib] = ia;
      } else if (d < d2B[ib]!) {
        d2B[ib] = d;
      }
    }
  }
  // Squared distances: the ratio is squared too.
  const r2 = ratio * ratio;
  const out: number[] = [];
  for (let ia = 0; ia < nA; ia++) {
    const ib = bestB[ia]!;
    if (
      ib >= 0 &&
      bestA[ib] === ia &&
      d1A[ia]! < r2 * d2A[ia]! &&
      d1B[ib]! < r2 * d2B[ib]!
    ) {
      out.push(ia, ib);
    }
  }
  return Int32Array.from(out);
}

/**
 * LightGlue's matches whose score is above `bar`, flat `[ia, ib, ...]`;
 * entries past A's keypoints and indices outside B are dropped.
 *
 * @throws Error when the model gave no scores.
 */
export function pairsAboveScore(
  out: LightGlueOutput,
  nA: number,
  nB: number,
  bar: number,
): Int32Array {
  const scores = out.mscores0;
  if (scores === null) {
    throw new Error("SIFT LightGlue: no mscores0 output for the score bar");
  }
  const pairs: number[] = [];
  const n = Math.min(out.matches0.length, scores.length, nA);
  for (let i = 0; i < n; i++) {
    const m = Number(out.matches0[i]);
    if (m >= 0 && m < nB && scores[i]! > bar) {
      pairs.push(i, m);
    }
  }
  return Int32Array.from(pairs);
}

/** What the geometric check found. */
export interface Verification {
  readonly inliers: number;
  readonly iters: number;
}

/**
 * The matches' essential matrix by sampled 8-point fits (`VERIFY`): how many agree with
 * the best one and how many rounds it took. Fewer than 8 matches cannot
 * give a model: 0 inliers, 0 rounds. Both frames have `width` x `height`.
 */
export function verifyMatches(
  pairs: Int32Array,
  a: Points,
  b: Points,
  width: number,
  height: number,
  tools: Pick<EngineTools, "ransacE" | "makeRng">,
): Verification {
  const n = pairs.length / 2;
  if (n < 8) {
    return { inliers: 0, iters: 0 };
  }
  const f = VERIFY.focalPerLongEdge * Math.max(width, height);
  const cx = (width - 1) / 2;
  const cy = (height - 1) / 2;
  const x1s: number[][] = [];
  const x2s: number[][] = [];
  for (let i = 0; i < n; i++) {
    const ia = pairs[2 * i]!;
    const ib = pairs[2 * i + 1]!;
    x1s.push([(a.x[ia]! - cx) / f, (a.y[ia]! - cy) / f]);
    x2s.push([(b.x[ib]! - cx) / f, (b.y[ib]! - cy) / f]);
  }
  const stats: RansacStats = {};
  const res = tools.ransacE(
    x1s,
    x2s,
    VERIFY.thresholdPx / f,
    tools.makeRng(VERIFY.seed),
    VERIFY.maxIters,
    stats,
  );
  return { inliers: res?.inliers.length ?? 0, iters: stats.iters ?? 0 };
}

/** A load that worked, or why it did not. */
type Loaded<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: string };

/** The loaded model as the arms use it. */
interface EngineLightGlue {
  run(a: LightGlueSiftFrame, b: LightGlueSiftFrame): Promise<LightGlueOutput>;
  readonly load: LoadTiming;
  readonly downloads: readonly DownloadRecord[];
  readonly notes: readonly string[];
  dispose(): void;
}

/** Everything the arms load once per worker. */
export interface EngineLoaded {
  readonly backend: AlikedBackend;
  readonly tools: Loaded<EngineTools>;
  /** Importing sift.js and geometry.js. */
  readonly toolsMs: number;
  readonly toolDownloads: readonly DownloadRecord[];
  readonly lightGlue: Loaded<EngineLightGlue>;
  /** True when anything failed to load: the worker loads it again next pair. */
  readonly failed: boolean;
  dispose(): void;
}

/**
 * Loads sift.js, geometry.js and the LightGlue model on `backend`. Never
 * rejects: a failure is kept in the result, so the arms that do not need
 * the failed part still run (no model: the nearest neighbour arm runs).
 */
export async function loadEngine(
  backend: AlikedBackend,
  deps: LoadDeps,
  loadModel: (
    backend: AlikedBackend,
    deps: LoadDeps,
  ) => Promise<SiftLightGlueModel> = loadSiftLightGlueModel,
): Promise<EngineLoaded> {
  const t0 = deps.now();
  let tools: Loaded<EngineTools>;
  try {
    const [sift, geometry] = await Promise.all([
      deps.importModule(SIFT_URL),
      deps.importModule(GEOMETRY_URL),
    ]);
    tools = { ok: true, value: engineToolsOf(sift, geometry) };
  } catch (e) {
    tools = { ok: false, error: `init: ${errorText(e)}` };
  }
  const toolsMs = deps.now() - t0;
  const toolDownloads: DownloadRecord[] = [];
  for (const [url, label] of [
    [SIFT_URL, "sift.js"],
    [GEOMETRY_URL, "geometry.js"],
  ] as const) {
    const r = summarizeResources(deps.resources(), url, label);
    if (r) {
      toolDownloads.push(r);
    }
  }
  let lightGlue: Loaded<EngineLightGlue>;
  if (!tools.ok) {
    lightGlue = tools;
  } else {
    try {
      const m = await loadModel(backend, deps);
      lightGlue = {
        ok: true,
        value: {
          run: (a, b) => runSiftLightGlue(m, a, b),
          load: m.load,
          downloads: m.downloads,
          notes: m.notes,
          dispose: () => {
            m.session.release().catch(() => undefined);
          },
        },
      };
    } catch (e) {
      lightGlue = { ok: false, error: `init: ${errorText(e)}` };
    }
  }
  return {
    backend,
    tools,
    toolsMs,
    toolDownloads,
    lightGlue,
    failed: !tools.ok || !lightGlue.ok,
    dispose: () => {
      if (lightGlue.ok) {
        lightGlue.value.dispose();
      }
    },
  };
}

/** One frame pair's SIFT at one size, with or without CLAHE. */
interface Extracted {
  readonly kp: readonly [SiftKeypoints, SiftKeypoints];
  readonly claheMs: readonly [number, number] | null;
  readonly extractMs: readonly [number, number];
}

/** A pair resized and turned grey at one size, and its plain SIFT. */
interface Prepared {
  readonly longEdge: number;
  readonly width: number;
  readonly height: number;
  readonly resizeMs: number;
  readonly grey: readonly [Uint8Array, Uint8Array];
  readonly plain: Extracted;
}

const NN_LABEL = "Engine SIFT + NN 0.8";

const lgId = (clahe: boolean, bar: number, backend: string): string =>
  `${ENGINE_ID_PREFIX}${clahe ? "clahe-" : ""}lg-${String(bar)}-${backend}`;
const lgLabel = (clahe: boolean, bar: number, backend: string): string =>
  `Engine SIFT${clahe ? ` + CLAHE ${claheName(CLAHE_T8C2)}` : ""} + LightGlue ${String(bar)} ${backend}`;

const VERIFY_NOTE = `verify: essential matrix from sampled 8-point fits (geometry.js ransacE), assumed focal ${String(VERIFY.focalPerLongEdge)} x long edge, principal point at the centre, Sampson threshold ${String(VERIFY.thresholdPx)} px, at most ${String(VERIFY.maxIters)} rounds, seed ${String(VERIFY.seed)}; no level check (photos carry no camera tilt)`;
const SIFT_NOTE = `sift.js contrast scale 1, first octave 0, up to ${String(ENGINE_MAX_FEATURES)} keypoints plus orientation duplicates; grey rounded to 0..255 after resizing`;
const KEPT_NOTE = "loaded for an earlier pair";

const points = (k: SiftKeypoints): Points => ({
  x: Float32Array.from({ length: k.n }, (_, i) => k.x[i]!),
  y: Float32Array.from({ length: k.n }, (_, i) => k.y[i]!),
});

function extract(
  tools: EngineTools,
  grey: readonly [Uint8Array, Uint8Array],
  width: number,
  height: number,
  clahe: boolean,
  now: () => number,
): Extracted {
  const claheMs: number[] = [];
  const extractMs: number[] = [];
  const kp = grey.map((g) => {
    let src = g;
    if (clahe) {
      const t = now();
      src = claheGrey(g, width, height, CLAHE_T8C2);
      claheMs.push(now() - t);
    }
    const t = now();
    const f = Float32Array.from(src, (v) => v / 255);
    const r = tools.detect(f, width, height, ENGINE_MAX_FEATURES, 0, 1);
    extractMs.push(now() - t);
    if (!Number.isInteger(r.n) || r.n < 0 || r.desc.length < r.n * DIM) {
      throw new Error(`sift.js: malformed result (n=${String(r.n)})`);
    }
    return r;
  });
  return {
    kp: [kp[0]!, kp[1]!],
    claheMs: clahe ? [claheMs[0]!, claheMs[1]!] : null,
    extractMs: [extractMs[0]!, extractMs[1]!],
  };
}

function prepare(
  tools: EngineTools,
  a: Frame,
  b: Frame,
  longEdge: number,
  now: () => number,
): Prepared {
  const t = now();
  const { width, height } = sizeForLongEdge(a.width, a.height, longEdge);
  const grey: [Uint8Array, Uint8Array] = [
    toGrayBytes(resizeFrame(a, width, height)),
    toGrayBytes(resizeFrame(b, width, height)),
  ];
  const resizeMs = now() - t;
  return {
    longEdge,
    width,
    height,
    resizeMs,
    grey,
    plain: extract(tools, grey, width, height, false, now),
  };
}

function failedSize(longEdge: number, error: string): SizeResult {
  return {
    longEdge,
    width: 0,
    height: 0,
    extract: summarize([]),
    match: summarize([]),
    keypoints: NaN,
    descriptorBytes: NaN,
    matches: NaN,
    correct: null,
    sample: null,
    error,
  };
}

/** A size's result from its features, matches and check. */
function measured(
  p: Prepared,
  fe: Extracted,
  pairs: Int32Array,
  matchMs: number,
  tools: EngineTools,
  bytesPerKeypoint: number,
  now: () => number,
): SizeResult {
  const [ka, kb] = fe.kp;
  const a = points(ka);
  const b = points(kb);
  const t = now();
  const v = verifyMatches(pairs, a, b, p.width, p.height, tools);
  const verifyMs = now() - t;
  const kp = lowerMedian([ka.n, kb.n]);
  const stages: StageTiming = {
    resizeMs: p.resizeMs,
    claheMs: fe.claheMs,
    extractMs: fe.extractMs,
    matchMs,
    verifyMs,
    inliers: v.inliers,
    verifyIters: v.iters,
    keypoints: [ka.n, kb.n],
    matches: pairs.length / 2,
  };
  return {
    longEdge: p.longEdge,
    width: p.width,
    height: p.height,
    extract: summarize(fe.extractMs),
    match: summarize([matchMs]),
    keypoints: kp,
    descriptorBytes: kp * bytesPerKeypoint,
    matches: pairs.length / 2,
    correct: null,
    sample: { a, b, pairs },
    error: null,
    stages,
  };
}

function errorResult(
  id: string,
  label: string,
  backend: string,
  error: string,
): MethodResult {
  return {
    id,
    label,
    backend,
    downloads: [],
    initMs: NaN,
    notes: [],
    sizes: [],
    error,
  };
}

/**
 * Runs the five arms on a pair, in this order: nearest neighbour (480 and
 * 640 px), LightGlue 0.1 and 0.2, CLAHE + LightGlue 0.1 and 0.2 (640 px).
 * `fresh` is true on the pair that loaded `loaded`: its arms carry the
 * load times and downloads, later pairs' an init of 0. A size that fails
 * is kept with its error; the other arms go on.
 */
export async function runEngineArms(
  loaded: EngineLoaded,
  a: Frame,
  b: Frame,
  now: () => number,
  fresh: boolean,
): Promise<MethodResult[]> {
  const bk = loaded.backend;
  const lgArms = [false, true].flatMap((clahe) =>
    SCORE_BARS.map((bar) => ({
      clahe,
      bar,
      id: lgId(clahe, bar, bk),
      label: lgLabel(clahe, bar, bk),
    })),
  );
  if (!loaded.tools.ok) {
    const { error } = loaded.tools;
    return [
      errorResult(`${ENGINE_ID_PREFIX}nn`, NN_LABEL, "js (worker)", error),
      ...lgArms.map((arm) => errorResult(arm.id, arm.label, bk, error)),
    ];
  }
  const tools = loaded.tools.value;
  const kept = fresh ? [] : [KEPT_NOTE];

  const nnSizes: SizeResult[] = [];
  const prepared = new Map<number, Prepared>();
  const prep = (edge: number): Prepared => {
    const had = prepared.get(edge);
    if (had) {
      return had;
    }
    const p = prepare(tools, a, b, edge, now);
    prepared.set(edge, p);
    return p;
  };
  for (const edge of ENGINE_NN_EDGES) {
    try {
      const p = prep(edge);
      const [ka, kb] = p.plain.kp;
      const t = now();
      const pairs = ratioMatches(ka.desc, ka.n, kb.desc, kb.n);
      const matchMs = now() - t;
      nnSizes.push(measured(p, p.plain, pairs, matchMs, tools, DIM, now));
    } catch (e) {
      nnSizes.push(failedSize(edge, errorText(e)));
    }
  }
  const results: MethodResult[] = [
    {
      id: `${ENGINE_ID_PREFIX}nn`,
      label: NN_LABEL,
      backend: "js (worker)",
      downloads: fresh ? loaded.toolDownloads : [],
      initMs: fresh ? loaded.toolsMs : 0,
      notes: [
        SIFT_NOTE,
        `mutual nearest neighbour with the ratio test ${String(ENGINE_RATIO)} both ways (L2)`,
        VERIFY_NOTE,
        ...(fresh
          ? ["init = sift.js and geometry.js imported, download included"]
          : kept),
      ],
      sizes: nnSizes,
      error: null,
    },
  ];

  const lg = loaded.lightGlue;
  if (!lg.ok) {
    return [
      ...results,
      ...lgArms.map((arm) => errorResult(arm.id, arm.label, bk, lg.error)),
    ];
  }
  const sizeOf = new Map<string, SizeResult>();
  for (const clahe of [false, true]) {
    const mine = lgArms.filter((arm) => arm.clahe === clahe);
    try {
      const p = prep(ENGINE_LG_EDGE);
      const fe = clahe
        ? extract(tools, p.grey, p.width, p.height, true, now)
        : p.plain;
      const [ka, kb] = fe.kp;
      const t = now();
      const out: LightGlueOutput =
        ka.n === 0 || kb.n === 0
          ? { matches0: [], mscores0: [] }
          : await lg.value.run(
              lightGlueSiftFrame(ka, Infinity, p.width, p.height),
              lightGlueSiftFrame(kb, Infinity, p.width, p.height),
            );
      const matchMs = now() - t;
      for (const arm of mine) {
        const pairs = pairsAboveScore(out, ka.n, kb.n, arm.bar);
        sizeOf.set(
          arm.id,
          measured(p, fe, pairs, matchMs, tools, DIM * 4, now),
        );
      }
    } catch (e) {
      for (const arm of mine) {
        sizeOf.set(arm.id, failedSize(ENGINE_LG_EDGE, errorText(e)));
      }
    }
  }
  lgArms.forEach((arm, i) => {
    const first = fresh && i === 0;
    results.push({
      id: arm.id,
      label: arm.label,
      backend: `${bk} (execution provider)`,
      downloads: first ? lg.value.downloads : [],
      initMs: fresh ? lg.value.load.sessionMs : 0,
      notes: [
        SIFT_NOTE,
        ...(arm.clahe
          ? [
              `CLAHE tiles ${String(CLAHE_T8C2.tiles)}, clip ${String(CLAHE_T8C2.clipLimit)} on the grey before SIFT`,
            ]
          : []),
        `every keypoint into LightGlue (RootSIFT, UBC bin order); matches kept above score ${String(arm.bar)}`,
        "one model session for the four LightGlue arms and one model run per front end; the 640 px plain keypoints are the nearest neighbour arm's, so shared stage times appear in each arm",
        VERIFY_NOTE,
        ...(first ? lg.value.notes : []),
        ...(fresh
          ? [
              "init = session created; the model load is reported once, on the first LightGlue arm",
            ]
          : kept),
      ],
      sizes: [sizeOf.get(arm.id)!],
      error: null,
      ...(first ? { load: lg.value.load } : {}),
    });
  });
  return results;
}
