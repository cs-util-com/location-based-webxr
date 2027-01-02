/**
 * Test-only: one visit to the live splat page in a browser whose storage works
 * as the real one does, with a worker the test speaks for and a view that shows
 * what it is given.
 */
import { combineReducers, configureStore } from "@reduxjs/toolkit";
import { vi } from "vitest";

import {
  createLiveRun,
  type LiveRunDeps,
  type LiveWorker,
} from "../splat-live/live-run.js";
import { liveActions as A, liveReducer } from "../splat-live/live-slice.js";
import { liveSwitches } from "../splat-live/live-switches.js";
import type { LiveView } from "../splat-live/live-view.js";
import type { FromLive, RunCarry, ToLive } from "../splat-live/live-trainer.js";
import { scanReducer } from "../splat-live/scan-slice.js";
import { createRunKeeper } from "../splat-live/run-keeper.js";
import { createRunLog } from "../splat-trainer/run-log.js";
import { readSplatInputs } from "../splat-trainer/recording-reader.js";
import type { GpuProbe } from "../splat-trainer/trainer-adapter.js";
import { TRAINER_DEFAULTS } from "../splat-trainer/trainer-defaults.js";
import { windowPlanner } from "../splat-trainer/window-plan.js";
import { viewerReducer } from "../splat-viewer/viewer-slice.js";
import { withZipBlobDirectory } from "../zip-blob.js";
import type { keptBed } from "./kept-run-bed.js";
import { idle } from "./live-run-bed.js";
import { buildSyntheticRecording } from "./synthetic-recording.js";

/** The steps of a piece here. */
export const STEPS = 8000;
const CARRY: RunCarry = { radius: 3, lastRefine: 0 };
const RESULT = {
  ...{ step: STEPS, splats: 9, heldOutDb: 21, atCameraDb: 25, photosUsed: 5 },
  speed: { steps: 1, s: 1, restedS: 0 },
};

export interface Visit extends Partial<
  Pick<
    LiveRunDeps,
    | "scanDone"
    | "place"
    | "readPhotos"
    | "line"
    | "pace"
    | "join"
    | "joinMost"
    | "toSpz"
  >
> {
  readonly search?: string;
  readonly gpu?: GpuProbe;
  /** The view cannot show anything. */
  readonly blind?: boolean;
  /** It cannot show the splats whose text this matches. */
  readonly cannotShow?: RegExp;
  readonly now?: () => number;
  /** The length of a piece, m. */
  readonly windowM?: number;
  /** Hears how the view tells that it is moved. */
  readonly onMoving?: (tell: (moving: boolean) => void) => void;
}

/** One visit to the page in `bed`'s browser. A walk of 48 photos has three
 *  pieces there. */
export function visit(
  bed: ReturnType<typeof keptBed>,
  {
    search = "",
    gpu = { kind: "ready" },
    blind = false,
    cannotShow,
    now = () => 0,
    onMoving,
    windowM = 8,
    ...over
  }: Visit = {},
) {
  const tab = bed.tab();
  // As the page has it, with the viewer's state beside the run's.
  const whole = configureStore({
    reducer: combineReducers({
      ...{ live: liveReducer, viewer: viewerReducer, scan: scanReducer },
    }),
  });
  const store = {
    getState: () => whole.getState().live,
    dispatch: whole.dispatch,
  };
  const log = createRunLog({ key: "log", storage: null, now });
  const sent: ToLive[] = [];
  const shown: Blob[] = [];
  /** The places the view stood at. */
  const stood: (readonly number[])[] = [];
  const disposed: () => void = vi.fn();
  const measure = vi.fn<LiveView["measure"]>();
  const read: LiveRunDeps["read"] = vi.fn((file: Blob) =>
    readSplatInputs(file),
  );
  let worker: LiveWorker | null = null;
  /** Workers alive now, and the most there ever were. */
  const workers = { now: 0, most: 0, made: 0 };
  /** Each worker there was, for a late word. */
  const voices: LiveWorker[] = [];
  const settings = {
    ...{ ...TRAINER_DEFAULTS, windowM, minFrames: 5, minHoldouts: 1 },
    ...{ minIterations: STEPS, maxIterations: STEPS },
  };
  const run = createLiveRun({
    ...{ store, log, read, now, switches: liveSwitches(search), settings },
    plan: windowPlanner(settings),
    spawn: () => {
      workers.now++;
      workers.made++;
      workers.most = Math.max(workers.most, workers.now);
      let alive = true;
      worker = {
        postMessage: (m) => void sent.push(m),
        terminate() {
          if (alive) workers.now--;
          alive = false;
        },
        ...{ onmessage: null, onerror: null },
      };
      voices.push(worker);
      return worker;
    },
    probe: () => Promise.resolve(gpu),
    takeIn: (file) => Promise.resolve(file),
    readPhotos: (_, entries) =>
      Promise.resolve(entries.map((e) => new Blob([`photo ${e}`]))),
    line: () => [[{ atM: 0, position: [0, 0, 0], look: [0, 0, -1] }]],
    decode: () => Promise.resolve({ close() {} } as ImageBitmap),
    makeView: (hooks) => {
      onMoving?.(hooks.onMoving);
      return {
        ...{ home() {}, repaint() {}, dispose: disposed, measure },
        begin: (_, pose) => void stood.push(pose.position),
        show: async (ply) => {
          if (cannotShow?.test(await ply.text())) throw new Error("no memory");
          shown.push(ply);
          return blind
            ? Promise.reject(new Error("no memory"))
            : Promise.resolve();
        },
      };
    },
    keeper: createRunKeeper({
      ...{ nav: tab.nav, now, log: (line) => void log.line(line) },
      logText: () => log.text(),
      onKept: (kept) => void store.dispatch(A.keptChanged(kept)),
    }),
    toSpz: () => Promise.reject(new Error("not here")),
    forEditor: async (ply) => new Blob([`turned ${await ply.text()}`]),
    join: async (pieces) =>
      new Blob([
        `joined ${(await Promise.all(pieces.map((p) => p.ply.text()))).join(" + ")}`,
      ]),
    joinMost: 1e9,
    ...over,
  });
  /** Pieces the worker is done with. */
  let done = 0;
  const say = (data: FromLive): void => {
    if (data.type === "ended" || data.type === "failed") done++;
    worker?.onmessage?.({ data });
  };
  /** Until the worker has a piece to speak of: a recording that is read again
   *  takes longer than an idle moment. */
  const busy = (): Promise<void> =>
    vi.waitFor(() => {
      if (opens().length <= done) throw new Error("the worker has no piece");
    });
  const opens = (): readonly ToLive[] => sent.filter((m) => m.type === "open");
  return {
    ...{
      tab,
      store,
      whole,
      log,
      sent,
      shown,
      stood,
      disposed,
      measure,
      read,
      run,
      workers,
    },
    ...{ say, opens, voices },
    types: () => sent.map((m) => m.type),
    phase: () => store.getState().phase,
    opened: () => opens()[0],
    async open(name: string, frames = 6, scan?: string) {
      const { file } = await buildSyntheticRecording({ frames });
      await run.open(new File([file], name), scan);
      await idle();
    },
    async splat(step: number, carry: RunCarry = CARRY) {
      await busy();
      say({ type: "step", step, from: 0, until: STEPS });
      const ply = new Blob([`splat ${String(step)}`]);
      say({ type: "splat", step, ply, carry });
      await idle();
    },
    async end(
      step: number = STEPS,
      what: string | ArrayBuffer = `splat ${String(step)}`,
    ) {
      await busy();
      say({
        ...{ type: "ended", ply: new Blob([what]) },
        ...{ carry: CARRY, result: { ...RESULT, step } },
      });
      await idle();
    },
    /** The page is gone, as when the browser kills it. */
    async dies() {
      await idle();
      tab.die();
    },
  };
}
export type LiveVisit = ReturnType<typeof visit>;

export const settled = async <T extends { run: unknown }>(v: T): Promise<T> => {
  await idle();
  return v;
};

/** Every entry of a saved file, as text, and its splats by their paths. */
export async function saved(v: LiveVisit) {
  const zip = await v.run.pack();
  if (zip === null) throw new Error("nothing to save");
  return withZipBlobDirectory(zip, async (dir) => {
    const read = async (path: string) => (await dir.read(path)).text();
    const manifest = await read("splat-package.json");
    const { stretches } = JSON.parse(manifest) as {
      stretches: { splat: string | null; reasons: string[] }[];
    };
    const splats: Record<string, string> = {};
    for (const { splat } of stretches)
      if (splat !== null) splats[splat] = await read(splat);
    return {
      ...{ manifest, stretches, splats },
      poses: await read("poses.json"),
      log: await read("run-log.txt"),
    };
  });
}
