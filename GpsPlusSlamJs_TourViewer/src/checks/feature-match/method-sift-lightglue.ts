/**
 * SIFT (the plain-JS sift.js) matched by LightGlue: COLMAP's
 * `sift-lightglue.onnx` export run by onnxruntime-web on WebGPU or WASM.
 * The model comes through the site's same-origin mirror route, because
 * GitHub release downloads send no CORS headers; its sha256 is checked
 * against the pinned value before a session is created.
 *
 * @see method-sift-lightglue.ts.md
 */
import { toGray } from "./bench-image";
import {
  lookupIn,
  summarizeResources,
  type DownloadRecord,
  type LoadDeps,
} from "./bench-net";
import type {
  BenchMethod,
  Features,
  LoadTiming,
  MethodRunner,
} from "./bench-run";
import { cachedModelBytes } from "./model-cache";
import { pairsFromMatches, pickName } from "./aliked-io";
import {
  loadOrtRuntime,
  ORT_PREFIX,
  type AlikedBackend,
  type OrtApi,
  type OrtSession,
} from "./method-aliked";
import { SIFT_URL, siftApi } from "./method-sift";
import {
  lightGlueSiftFeeds,
  lightGlueSiftFrame,
  type LightGlueSiftFrame,
  type SiftKeypoints,
} from "./sift-lightglue-io";

/**
 * The site worker's mirror of the pinned model (same origin); the mirror
 * reads COLMAP's 3.13.0 release asset (45,806,253 bytes).
 */
export const SIFT_LIGHTGLUE_PATH = "/api/model/sift-lightglue-3.13.0.onnx";
/** The pinned file's sha256, as COLMAP's own download check lists it. */
export const SIFT_LIGHTGLUE_SHA256 =
  "e0500228472b43f92b3d36881a09b3310d3b058b56187b246cc7b9ab6429096e";
/** Keypoints per frame unless the page asks otherwise. */
const SIFT_LIGHTGLUE_MAX_FEATURES = 512;

export interface SiftLightGlueOptions {
  /** The model URL; the mirror route on this page's origin by default. */
  readonly modelUrl?: string;
  /** The expected sha256 (hex); the pinned model's by default. */
  readonly sha256?: string;
  readonly maxFeatures?: number;
  /** The thread sift.js runs in, named in the notes; the main thread by default. */
  readonly place?: "main thread" | "worker";
}

const DIM = 128;

/** Lower-case hex sha256 of the bytes. */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    bytes as Uint8Array<ArrayBuffer>,
  );
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

/** The mirror route on this page's origin (relative when there is none). */
function defaultModelUrl(): string {
  const base = globalThis.location?.href;
  return base ? new URL(SIFT_LIGHTGLUE_PATH, base).href : SIFT_LIGHTGLUE_PATH;
}

/** The model loaded into a session, and what loading it cost. */
export interface SiftLightGlueModel {
  readonly ort: OrtApi;
  readonly session: OrtSession;
  readonly load: LoadTiming;
  /** The model file and the onnxruntime-web runtime. */
  readonly downloads: readonly DownloadRecord[];
  /** What went wrong with the model cache, if anything. */
  readonly notes: readonly string[];
}

/**
 * The runtime, the model (from the Cache API when a checked copy is
 * there, else the network, then kept) and a session on `backend`.
 *
 * @throws Error on a failed download, a model whose sha256 is not the
 *   expected one (before any session), or a session that cannot start.
 */
export async function loadSiftLightGlueModel(
  backend: AlikedBackend,
  deps: LoadDeps,
  options: Pick<SiftLightGlueOptions, "modelUrl" | "sha256"> = {},
): Promise<SiftLightGlueModel> {
  const url = options.modelUrl ?? defaultModelUrl();
  const expected = (options.sha256 ?? SIFT_LIGHTGLUE_SHA256).toLowerCase();
  const ort = await loadOrtRuntime(deps);
  let hashMs = 0;
  const model = await cachedModelBytes(
    url,
    "SIFT LightGlue matcher",
    {
      fetch: deps.fetch,
      now: deps.now,
      lookup: lookupIn(deps),
      caches: deps.caches ?? null,
    },
    async (bytes) => {
      const t = deps.now();
      const hash = await sha256Hex(bytes);
      hashMs += deps.now() - t;
      return hash === expected
        ? null
        : `SIFT LightGlue matcher: sha256 ${hash.slice(0, 12)}... of ${String(bytes.byteLength)} bytes is not the pinned model's ${expected.slice(0, 12)}... (wrong file from ${url})`;
    },
  );
  const t0 = deps.now();
  const session = await ort.InferenceSession.create(model.bytes, {
    executionProviders: [backend],
  });
  const sessionMs = deps.now() - t0;
  const downloads: DownloadRecord[] = [model.record];
  const runtime = summarizeResources(
    deps.resources(),
    ORT_PREFIX,
    "onnxruntime-web runtime",
  );
  if (runtime) {
    downloads.push(runtime);
  }
  return {
    ort,
    session,
    load: {
      modelFrom: model.from,
      modelMs: model.ms,
      modelBytes: model.bytes.byteLength,
      hashMs,
      sessionMs,
    },
    downloads,
    notes: model.notes,
  };
}

/** The model's raw output on a pair: B's index per keypoint of A (-1: none) and its score. */
export interface LightGlueOutput {
  readonly matches0: ArrayLike<number | bigint>;
  /** Null when the model has no second output. */
  readonly mscores0: ArrayLike<number> | null;
}

/**
 * One model run on a pair of frames with keypoints.
 *
 * @throws Error when the model gives no `matches0`.
 */
export async function runSiftLightGlue(
  model: Pick<SiftLightGlueModel, "ort" | "session">,
  a: LightGlueSiftFrame,
  b: LightGlueSiftFrame,
): Promise<LightGlueOutput> {
  const { ort, session } = model;
  const feeds = lightGlueSiftFeeds(a, b);
  const ins = session.inputNames;
  const out = await session.run(
    Object.fromEntries(
      feeds.map((f, i) => [
        pickName(ins, f.name, i),
        new ort.Tensor("float32", f.data, f.dims),
      ]),
    ),
  );
  const names = session.outputNames;
  const m = out[pickName(names, "matches0", 0)];
  if (!m) {
    throw new Error("SIFT LightGlue: no matches0 output");
  }
  const scores =
    names.length > 1 ? out[pickName(names, "mscores0", 1)] : undefined;
  return {
    matches0: m.data as ArrayLike<number | bigint>,
    mscores0: (scores?.data as ArrayLike<number> | undefined) ?? null,
  };
}

async function matchWith(
  model: Pick<SiftLightGlueModel, "ort" | "session">,
  a: Features,
  b: Features,
): Promise<Int32Array> {
  if (a.count === 0 || b.count === 0) {
    return new Int32Array(0);
  }
  const out = await runSiftLightGlue(
    model,
    a.payload as LightGlueSiftFrame,
    b.payload as LightGlueSiftFrame,
  );
  return pairsFromMatches(out.matches0, a.count, b.count);
}

/** SIFT keypoints matched by the SIFT LightGlue model, on one backend. */
export function siftLightGlueMethod(
  backend: AlikedBackend,
  deps: LoadDeps,
  options: SiftLightGlueOptions = {},
): BenchMethod {
  const max = options.maxFeatures ?? SIFT_LIGHTGLUE_MAX_FEATURES;
  return {
    id: `sift-lightglue-${backend}`,
    backend,
    label: `SIFT + LightGlue (onnxruntime-web) ${backend}`,
    async init(): Promise<MethodRunner> {
      const detect = siftApi(await deps.importModule(SIFT_URL));
      const model = await loadSiftLightGlueModel(backend, deps, options);
      const { session, load } = model;
      const downloads: DownloadRecord[] = [...model.downloads];
      const sift = summarizeResources(deps.resources(), SIFT_URL, "sift.js");
      if (sift) {
        downloads.push(sift);
      }
      return {
        backend: `${backend} (execution provider)`,
        downloads,
        initMs: load.sessionMs,
        notes: [
          `max ${String(max)} SIFT keypoints per frame (sift.js, ${options.place ?? "main thread"}), RootSIFT descriptors, sigma scales, orientations in (-pi, pi]`,
          `init = session created; model from ${load.modelFrom} in ${load.modelMs.toFixed(0)} ms, sha256 checked in ${load.hashMs.toFixed(0)} ms (neither in init)`,
          ...model.notes,
        ],
        extract: (frame) => {
          const r = detect(toGray(frame), frame.width, frame.height, max);
          const lg = lightGlueSiftFrame(
            r as unknown as SiftKeypoints,
            max,
            frame.width,
            frame.height,
          );
          const x = new Float32Array(lg.count);
          const y = new Float32Array(lg.count);
          for (let i = 0; i < lg.count; i++) {
            x[i] = lg.keypoints[i * 2]!;
            y[i] = lg.keypoints[i * 2 + 1]!;
          }
          return Promise.resolve({
            count: lg.count,
            descriptorBytes: lg.count * DIM * 4,
            x,
            y,
            payload: lg,
          });
        },
        match: (a, b) => matchWith(model, a, b),
        dispose: () => {
          session.release().catch(() => undefined);
        },
      };
    },
  };
}
