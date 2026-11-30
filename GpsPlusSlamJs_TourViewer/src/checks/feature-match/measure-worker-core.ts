/**
 * What the measuring worker does with one request: decode both photos,
 * cut and turn the squares of a rotation pair, run the ticked methods
 * once with the photo test's settings, and answer with the results. The
 * browser parts (the PNG decoder, the WebGPU probe, the method builder)
 * come in through `MeasureEnv`, so this runs in a unit test; the worker
 * entry `feature-match-measure.worker.ts` wires the real ones.
 *
 * @see measure-worker-core.ts.md
 */
import type { Frame } from "./bench-image";
import {
  runSettings,
  type Backend,
  type MethodSelection,
} from "./bench-methods";
import { errorText } from "./bench-net";
import {
  runBenchmark,
  type BenchMethod,
  type MethodResult,
  type MethodRunner,
} from "./bench-run";
import {
  ENGINE_ID_PREFIX,
  engineKeepId,
  runEngineArms,
  type EngineLoaded,
} from "./engine-sift-arms";
import { requestOf, type MeasureAnswer } from "./measure-protocol";
import { rotationSquare } from "./rotation-square";

export interface MeasureEnv {
  /** A stored PNG back as a frame, pixel for pixel. */
  readonly decode: (blob: Blob) => Promise<Frame>;
  /** Whether WebGPU runs here (asked in the worker: it has its own GPU). */
  readonly webgpu: () => Promise<boolean>;
  /** The methods to run, built for the worker. */
  readonly build: (selection: MethodSelection) => BenchMethod[];
  readonly now: () => number;
  /**
   * The methods this worker has loaded, by method id, kept for the next
   * pair. One per worker: a worker started again starts empty.
   */
  readonly kept: KeptRunners;
  /** Loads the engine SIFT arms' tools and model; absent: they never run. */
  readonly loadEngine?: (backend: Backend) => Promise<EngineLoaded>;
}

/**
 * Loaded method runners by method id (their ONNX sessions, sift.js), and
 * the engine SIFT arms' load under `engineKeepId` (an id no method has).
 */
type KeptRunners = Map<string, Promise<MethodRunner | EngineLoaded>>;

/** The note a runner loaded for an earlier pair adds to its result. */
const KEPT_NOTE = "loaded for an earlier pair";

/** A method that runs a model (it has a backend choice), unlike sift.js. */
const runsModel = (m: BenchMethod): boolean => m.backend !== undefined;

/**
 * Wraps each method so it loads once per worker: the first pair's load
 * is kept in `kept`, later pairs take it with an init time of 0, and the
 * per-pair dispose is a no-op. A load that fails is forgotten, so the
 * next pair tries again. At most one model method keeps its sessions:
 * loading one first disposes the others' kept runners (with two ticked,
 * each pair loads both). The fetched model bytes stay in the worker's
 * fetch memo, and a session's dispose may free its memory later.
 * The backend asked for is kept: a failed load reports it.
 */
function keepLoaded(
  methods: readonly BenchMethod[],
  kept: KeptRunners,
): BenchMethod[] {
  return methods.map((m) => ({
    id: m.id,
    label: m.label,
    ...(m.backend === undefined ? {} : { backend: m.backend }),
    init: async () => {
      // Method ids never start with the engine prefix: this entry is a runner.
      const had = kept.get(m.id) as Promise<MethodRunner> | undefined;
      if (had === undefined && runsModel(m)) {
        for (const other of methods) {
          if (other.id !== m.id && runsModel(other)) {
            drop(kept, other.id);
          }
        }
        dropEngine(kept);
      }
      const p = had ?? m.init();
      if (had === undefined) {
        kept.set(m.id, p);
        p.catch(() => {
          if (kept.get(m.id) === p) {
            kept.delete(m.id);
          }
        });
      }
      const r = await p;
      return {
        ...r,
        initMs: had === undefined ? r.initMs : 0,
        notes: had === undefined ? r.notes : [...r.notes, KEPT_NOTE],
        dispose: () => undefined,
      };
    },
  }));
}

/** Drops the engine arms' kept load (its model session), if any. */
function dropEngine(kept: KeptRunners): void {
  for (const id of [...kept.keys()]) {
    if (id.startsWith(ENGINE_ID_PREFIX)) {
      drop(kept, id);
    }
  }
}

/** Forgets the kept runner of method `id` and disposes it once loaded. */
function drop(kept: KeptRunners, id: string): void {
  const p = kept.get(id);
  kept.delete(id);
  p?.then(
    (runner) => {
      try {
        runner.dispose();
      } catch {
        // A broken session: nothing more to free, and no one to tell.
      }
    },
    () => undefined,
  );
}

/**
 * Drops the kept runner of every method whose pair failed (a size with an
 * error), so a broken session is loaded again for the next pair. A lost
 * GPU device is the page's to handle: it ends this worker (see
 * `measure-queue.ts`).
 */
function dropFailed(results: readonly MethodResult[], kept: KeptRunners) {
  for (const r of results) {
    if (r.sizes.some((s) => s.error !== null)) {
      drop(kept, r.id);
    }
  }
}

/**
 * Drops the kept runners of methods not built for this pair (unticked),
 * and the engine load unless `engineId` asks for it.
 */
function dropUnbuilt(
  methods: readonly BenchMethod[],
  kept: KeptRunners,
  engineId: string | null,
) {
  const built = new Set(methods.map((m) => m.id));
  if (engineId !== null) {
    built.add(engineId);
  }
  for (const id of [...kept.keys()]) {
    if (!built.has(id)) {
      drop(kept, id);
    }
  }
}

/**
 * The time a pair took to measure, in ms: both extracts and the match of
 * every size that ran. Downloads, session creation and failed sizes are
 * left out, so it is the cost of one more pair.
 */
export function measureMsOf(results: readonly MethodResult[]): number {
  let ms = 0;
  for (const r of results) {
    for (const s of r.sizes) {
      const t = 2 * s.extract.median + s.match.median;
      if (s.error === null && Number.isFinite(t)) {
        ms += t;
      }
    }
  }
  return ms;
}

/**
 * Runs the engine SIFT arms on the pair: their load is kept like a model
 * method's (one model in memory: loading it drops the methods' kept
 * sessions), and dropped after a pair where anything failed, so the next
 * pair loads it again. `ms` is the arms' run time, loads left out.
 */
async function measureEngine(
  env: MeasureEnv & { loadEngine: (b: Backend) => Promise<EngineLoaded> },
  backend: Backend,
  built: readonly BenchMethod[],
  a: Frame,
  b: Frame,
  log: (line: string) => void,
): Promise<{ results: MethodResult[]; ms: number }> {
  const id = engineKeepId(backend);
  const had = env.kept.get(id) as Promise<EngineLoaded> | undefined;
  if (had === undefined) {
    for (const m of built) {
      if (runsModel(m)) {
        drop(env.kept, m.id);
      }
    }
    log("Engine SIFT arms: loading");
  }
  const p = had ?? env.loadEngine(backend);
  env.kept.set(id, p);
  let loaded: EngineLoaded;
  try {
    loaded = await p;
  } catch (e) {
    env.kept.delete(id);
    throw e;
  }
  const t0 = env.now();
  const results = await runEngineArms(loaded, a, b, env.now, had === undefined);
  const ms = env.now() - t0;
  if (
    loaded.failed ||
    results.some(
      (r) => r.error !== null || r.sizes.some((s) => s.error !== null),
    )
  ) {
    drop(env.kept, id);
  }
  log(`Engine SIFT arms: done in ${ms.toFixed(0)} ms`);
  return { results, ms };
}

const hasJob = (data: unknown): number | null => {
  const job = (data as { job?: unknown } | null)?.job;
  return typeof job === "number" && Number.isInteger(job) && job > 0
    ? job
    : null;
};

/**
 * Answers one message: a request is measured and answered with progress
 * lines and then `done` or `failed`. A malformed message that names a job
 * is answered `failed`, so the page does not wait for it; one without a
 * job is dropped. Never rejects: a throw outside the measuring (a post
 * that cannot be sent) answers `failed` once more, and a post that throws
 * then too is given up (the page's timeout ends the job).
 */
export async function handleMeasure(
  data: unknown,
  env: MeasureEnv,
  post: (answer: MeasureAnswer) => void,
): Promise<void> {
  try {
    await answer(data, env, post);
  } catch (e) {
    const job = hasJob(data);
    if (job !== null) {
      try {
        post({ type: "failed", job, message: errorText(e) });
      } catch {
        // The page cannot be told; its timeout ends the job.
      }
    }
  }
}

async function answer(
  data: unknown,
  env: MeasureEnv,
  post: (answer: MeasureAnswer) => void,
): Promise<void> {
  const req = requestOf(data);
  if (req === null) {
    const job = hasJob(data);
    if (job !== null) {
      post({ type: "failed", job, message: "malformed request" });
    }
    return;
  }
  const { job } = req;
  let a: Frame;
  let b: Frame;
  let decodeMs: { a: number; b: number };
  try {
    const t0 = env.now();
    a = await env.decode(req.a);
    const t1 = env.now();
    b = await env.decode(req.b);
    decodeMs = { a: t1 - t0, b: env.now() - t1 };
  } catch (e) {
    post({
      type: "failed",
      job,
      message: `a photo could not be decoded: ${errorText(e)}`,
    });
    return;
  }
  try {
    if (req.turn !== null) {
      a = rotationSquare(a, 0).frame;
      b = rotationSquare(b, req.turn).frame;
    }
    const settings = runSettings(
      { pair: req.pair, backends: [], precisions: [], runs: 1 },
      await env.webgpu(),
    );
    const { engineSift, ...picked } = req.methods;
    const built = env.build({
      ...picked,
      xfeat: false,
      backends: settings.backends,
      precisions: settings.precisions,
    });
    const backend = settings.backends[0];
    const engineEnv =
      engineSift === true &&
      env.loadEngine !== undefined &&
      backend !== undefined
        ? { ...env, loadEngine: env.loadEngine }
        : null;
    dropUnbuilt(
      built,
      env.kept,
      engineEnv && backend ? engineKeepId(backend) : null,
    );
    const methods = keepLoaded(built, env.kept);
    const log = (line: string) => post({ type: "progress", job, line });
    log(settings.line);
    const results = await runBenchmark(
      methods,
      { a, b, warp: null },
      { sizes: req.sizes, runs: settings.runs, warmup: settings.warmup },
      { now: env.now, yieldToUi: () => Promise.resolve(), log },
    );
    dropFailed(results, env.kept);
    const engine =
      engineEnv && backend
        ? await measureEngine(engineEnv, backend, built, a, b, log)
        : { results: [], ms: 0 };
    post({
      type: "done",
      job,
      results: [...results, ...engine.results],
      frames: {
        a: { width: a.width, height: a.height },
        b: { width: b.width, height: b.height },
      },
      settings: settings.line,
      measureMs: measureMsOf(results) + engine.ms,
      decodeMs,
    });
  } catch (e) {
    post({ type: "failed", job, message: errorText(e) });
  }
}
