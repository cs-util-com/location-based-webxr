/**
 * The splat trainer page's store and its side effects. The slice decides
 * what happens; the listeners here make it happen: they read the dropped
 * recording, probe the graphics card, start the trainer on whichever
 * stretch the state says is training (and abort it the moment the state
 * says otherwise), and write the saved file. Things that are not state -
 * the File, the decoded recording, preview pictures, trained splats, the
 * running job's AbortController - live in side tables keyed by the ids the
 * state holds.
 *
 * @see trainer-page-store.ts.md
 */

import { configureStore, createListenerMiddleware } from "@reduxjs/toolkit";
import {
  releaseUnusedPick,
  type SaveFilePick,
} from "gps-plus-slam-app-framework/storage/save-target";

import type {
  ReadProgress,
  SplatInputs,
  SplatInputsRead,
} from "./recording-reader.js";
import type { WalkedLine } from "../splat-view/splat-package-format.js";
import { closePicture, type KeptLook } from "./kept-look.js";
import { buildPackage, packageFileName } from "./save-package.js";
import { isFinished, leavesSplat, sharperSeconds } from "./sharper-version.js";
import {
  failedJudgement,
  type TrainerAdapter,
  type TrainRequest,
  type VersionName,
  type WindowJudgement,
  type WindowTrainResult,
} from "./trainer-adapter.js";
import {
  currentWindow,
  initialTrainerPageState,
  trainerPageActions as A,
  trainerPageReducer,
  type TrainerPageState,
  type WindowState,
} from "./trainer-page-slice.js";
import {
  type PlannedWindow,
  summaryOf,
  type WindowPlanner,
} from "./window-plan.js";

/** A step of a save, for the run's log. */
export type SaveNote =
  | { readonly kind: "started" }
  /** The file is made; it is not written yet. */
  | { readonly kind: "packed"; readonly bytes: number }
  /** With `download` it was only handed to the browser as a download. */
  | { readonly kind: "saved"; readonly download?: true }
  | { readonly kind: "cancelled" }
  /** `names` are the file names `message` may carry. */
  | {
      readonly kind: "failed";
      readonly message: string;
      readonly names: readonly string[];
    };

export interface TrainerPageDeps {
  readonly adapter: TrainerAdapter;
  /** A phone, tablet or headset (`trainer-device.ts`): its graphics are
   *  always built in, so nobody is warned of that or asked to accept it. */
  readonly handheld?: boolean;
  /** The adapter lines up the photos before a sharper version. */
  readonly linesUp?: boolean;
  /** Reads a recording, reporting entries read of the total. */
  readonly read: (
    file: Blob,
    onProgress: ReadProgress,
  ) => Promise<SplatInputsRead>;
  readonly plan: WindowPlanner;
  /** How many times the first version's steps a sharper one of a stretch
   *  trains (`sharper-settings.ts`). */
  readonly stepGain: (stretch: PlannedWindow) => number;
  /** The walked line through the photos (`walked-line.ts`). */
  readonly line: (captures: SplatInputs["captures"]) => WalkedLine;
  /** Writes the saved file into a picked handle. */
  readonly write: (handle: FileSystemFileHandle, blob: Blob) => Promise<void>;
  /** Saves without a picked handle; false when the person cancelled. */
  readonly download: (blob: Blob, name: string) => Promise<boolean>;
  /** The current run alone, read just before packing. */
  readonly logText?: () => string;
  /** Hears each step of a save as it happens. */
  readonly onSave?: (note: SaveNote) => void;
  /**
   * What a finished stretch keeps of its last look in place of the
   * full-size picture for the rest of the session: a small picture and,
   * for the loupe, an encoded sharper copy (`kept-look.ts`). Absent, the
   * picture is kept as it is (for pictures that are small already).
   */
  readonly keepLook?: (picture: CanvasImageSource) => Promise<KeptLook>;
}

/** What there is of one version of each stretch, keyed by stretch id. */
interface VersionTables {
  /** The newest picture of each stretch's current attempt. */
  readonly previews: Map<string, CanvasImageSource>;
  /** A finished stretch's look encoded at the loupe's size, decoded only
   *  while the loupe shows it. */
  readonly sharpLooks: Map<string, Blob>;
  readonly splats: Map<string, Blob>;
}

/** What lives beside the store, keyed by recording or stretch id: of each
 *  stretch the first version's tables, and the sharper one's apart. A run
 *  is given the tables of its own version alone. */
export interface TrainerSideTables extends VersionTables {
  readonly files: Map<string, Blob>;
  readonly inputs: Map<string, SplatInputs>;
  /** The planned windows of each recording, with their frame lists. */
  readonly plans: Map<string, readonly PlannedWindow[]>;
  readonly sharper: VersionTables;
}

const versionTables = (): VersionTables => ({
  previews: new Map(),
  sharpLooks: new Map(),
  splats: new Map(),
});

/** The run the state wants now: a first version's or a sharper one's. */
interface WantedRun {
  /** Different for every run, so that a changed one is seen. */
  readonly key: string;
  readonly window: WindowState;
  readonly version: VersionName;
  /** The state's count of sharper runs. */
  readonly run: number;
}

/** What a failed save says of the file the person picked: the browser
 *  empties it as the dialog returns, and a new file and a replaced one
 *  cannot be told apart, so this must be true of both. */
const unwrittenPick = (name: string): string =>
  `The file "${name}" you picked was not written, and may now be empty.`;

const errorText = (err: unknown): string =>
  err instanceof Error ? err.message : String(err);

function wantedRun(s: TrainerPageState): WantedRun | null {
  const { current, run } = s.sharpen;
  const first = currentWindow(s);
  if (first !== undefined) {
    const key = `${first.id}#${String(first.attempt)}`;
    return { key, window: first, version: "first", run };
  }
  const window = s.windows.find((w) => w.id === current);
  return window === undefined
    ? null
    : {
        key: `${window.id} sharper#${String(run)}`,
        window,
        version: "sharper",
        run,
      };
}

const runKeyOf = (s: TrainerPageState): string | null =>
  wantedRun(s)?.key ?? null;

/** `result` as it is judged: a cancel nobody asked for (a trainer that gave
 *  up), and a run without a splat, are failures. A run the time limit ended
 *  keeps what it has; a failed one leaves nothing. */
function asJudged(
  result: WindowTrainResult,
  needsSplat: boolean,
): WindowTrainResult {
  if (result.outcome === "cancelled")
    return { ...result, outcome: "failed", ply: null };
  if (!leavesSplat(result.outcome)) return { ...result, ply: null };
  if (!needsSplat || result.ply !== null) return result;
  const detail =
    result.outcome === "deadline"
      ? "It ran out of time before there was a splat."
      : "It gave no splat.";
  return { ...result, outcome: "failed", detail };
}

export function createTrainerPageStore(deps: TrainerPageDeps) {
  const listener = createListenerMiddleware<TrainerPageState>();
  const store = configureStore({
    reducer: trainerPageReducer,
    preloadedState: initialTrainerPageState(
      deps.adapter.kind,
      deps.linesUp === true,
    ),
    middleware: (getDefault) => getDefault().prepend(listener.middleware),
  });
  const sides: TrainerSideTables = {
    files: new Map(),
    inputs: new Map(),
    plans: new Map(),
    ...versionTables(),
    sharper: versionTables(),
  };
  let job: { key: string; ctrl: AbortController } | null = null;

  /** A new look for a stretch; the look it replaces is closed, and a
   *  sharp copy kept of an earlier attempt is let go. */
  function setPreview(
    of: VersionTables,
    id: string,
    picture: CanvasImageSource,
  ): void {
    const old = of.previews.get(id);
    if (old !== picture) closePicture(old);
    of.previews.set(id, picture);
    of.sharpLooks.delete(id);
  }

  function dropPreview(of: VersionTables, id: string): void {
    closePicture(of.previews.get(id));
    of.previews.delete(id);
    of.sharpLooks.delete(id);
  }

  function dropAllPreviews(): void {
    for (const of of [sides, sides.sharper]) {
      for (const id of [...of.previews.keys()]) dropPreview(of, id);
    }
  }

  /** Lets go of what a sharper version left that is not there to choose:
   *  not begun, stopped or failed. */
  function dropUnfinishedSharper(windows: readonly WindowState[]): void {
    for (const w of windows) {
      const status = w.sharper?.status;
      if (status === "ready" || status === "training") continue;
      dropPreview(sides.sharper, w.id);
      sides.sharper.splats.delete(w.id);
    }
  }

  /**
   * Swaps a finished stretch's full-size look for what `keepLook` keeps
   * of it (a small picture, and a sharp copy for the loupe); a look that
   * cannot be kept is let go. A look replaced or dropped meanwhile is
   * left alone, and the copy made of it closed.
   */
  async function keepSmallPreview(
    of: VersionTables,
    id: string,
  ): Promise<void> {
    const big = of.previews.get(id);
    if (big === undefined || deps.keepLook === undefined) return;
    let kept: KeptLook | null;
    try {
      kept = await deps.keepLook(big);
    } catch {
      kept = null;
    }
    if (of.previews.get(id) !== big) {
      if (kept !== null && kept.small !== big) closePicture(kept.small);
      return;
    }
    if (kept === null) {
      dropPreview(of, id);
      return;
    }
    setPreview(of, id, kept.small);
    if (kept.sharp !== null) of.sharpLooks.set(id, kept.sharp);
  }
  let nextRecording = 1;
  let disposed = false;

  async function probe(): Promise<void> {
    const found = await deps.adapter
      .probe()
      .catch(() => ({ kind: "no-webgpu" as const }));
    if (disposed) return;
    const expected = found.kind === "integrated" && deps.handheld === true;
    store.dispatch(
      A.probeFinished(
        expected ? "ready" : found.kind,
        "detail" in found ? found.detail : null,
      ),
    );
  }

  listener.startListening({
    actionCreator: A.recheckRequested,
    effect: () => probe(),
  });

  listener.startListening({
    actionCreator: A.readingStarted,
    effect: async ({ payload: { id } }, api) => {
      const file = sides.files.get(id);
      if (file === undefined) return;
      // One state change per whole percent: a recording has thousands of
      // entries, and the page needs no more than a hundred steps.
      let shown = -1;
      const onProgress: ReadProgress = (done, total) => {
        if (disposed || api.getState().recording?.id !== id) return;
        const pct = total > 0 ? Math.floor((done / total) * 100) : 0;
        if (pct === shown) return;
        shown = pct;
        api.dispatch(A.readProgressed({ id, done, total }));
      };
      let read: SplatInputsRead;
      try {
        read = await deps.read(file, onProgress);
      } catch (err) {
        read = { kind: "refused", reason: errorText(err) };
      }
      if (api.getState().recording?.id !== id) return;
      if (read.kind === "refused") {
        sides.files.delete(id);
        api.dispatch(
          A.readRefused(
            read.code === undefined
              ? { id, reason: read.reason }
              : { id, reason: read.reason, code: read.code },
          ),
        );
        return;
      }
      const { inputs } = read;
      let planned: readonly PlannedWindow[];
      let line: WalkedLine;
      try {
        planned = deps.plan(inputs);
        line = deps.line(inputs.captures);
      } catch (err) {
        // The planner's own words: an empty plan would claim the
        // recording has no camera positions.
        sides.files.delete(id);
        api.dispatch(A.readRefused({ id, reason: errorText(err) }));
        return;
      }
      sides.inputs.set(id, inputs);
      sides.plans.set(id, planned);
      const c = inputs.census;
      api.dispatch(
        A.readFinished({
          id,
          census: {
            frames: c.frames,
            skippedFrames: c.skippedFrames,
            otherSizeFrames: c.otherSizeFrames,
            pathM: c.pathM,
            medianSpacingM: c.medianSpacingM,
            frameWidth: c.frameWidth,
            frameHeight: c.frameHeight,
            depthSamples: c.depthSamples,
          },
          line,
          windows: planned.map((p) => ({
            ...summaryOf(p),
            stepGain: deps.stepGain(p),
            // Its own only: a borrowed one counts where it lies.
            holdouts: p.window.holdouts.filter((i) => p.window.core.includes(i))
              .length,
          })),
        }),
      );
    },
  });

  listener.startListening({
    actionCreator: A.anotherRecordingChosen,
    effect: () => {
      sides.files.clear();
      sides.inputs.clear();
      sides.plans.clear();
      dropAllPreviews();
      sides.splats.clear();
      sides.sharper.splats.clear();
    },
  });

  /** Keeps exactly one job running, for what the state wants trained. */
  listener.startListening({
    predicate: (_action, cur, prev) => runKeyOf(cur) !== runKeyOf(prev),
    effect: (_action, api) => {
      const state = api.getState();
      const wanted = wantedRun(state);
      const key = wanted?.key ?? null;
      if (job !== null && job.key !== key) {
        job.ctrl.abort();
        job = null;
      }
      for (const w of state.windows) {
        if (w.status === "stopped" || w.status === "queued")
          dropPreview(sides, w.id);
        // Its splat went with the yes to training it again.
        if (!isFinished(w)) sides.splats.delete(w.id);
      }
      dropUnfinishedSharper(state.windows);
      const recording = state.recording;
      if (wanted === null || recording === null || job !== null) return;
      const { window: w, version } = wanted;
      const inputs = sides.inputs.get(recording.id);
      const planned = sides.plans.get(recording.id)?.find((p) => p.id === w.id);
      const file = sides.files.get(recording.id);
      if (inputs === undefined || planned === undefined || file === undefined)
        return;
      const ctrl = new AbortController();
      job = { key: wanted.key, ctrl };
      dropPreview(version === "sharper" ? sides.sharper : sides, w.id);
      const less =
        version === "sharper" ? w.sharper?.lessMemory === true : w.lessMemory;
      const request: TrainRequest = {
        window: planned,
        attempt: w.attempt,
        timeScale: w.timeScale,
        ...(less ? { lessMemory: true as const } : {}),
        version,
        stepGain: version === "sharper" ? w.stepGain : 1,
        expectedS: version === "sharper" ? sharperSeconds(w) : null,
        inputs,
        recording: file,
      };
      void runJob(request, wanted.run, ctrl);
    },
  });

  async function runJob(
    request: TrainRequest,
    run: number,
    ctrl: AbortController,
  ): Promise<void> {
    const { id } = request.window;
    const { attempt } = request;
    const sharper = request.version === "sharper";
    const tables: VersionTables = sharper ? sides.sharper : sides;
    const live = (): boolean => !ctrl.signal.aborted && !disposed;
    let result: WindowTrainResult;
    try {
      result = await deps.adapter.trainWindow(
        request,
        {
          onProgress: (p) => {
            if (!live()) return;
            store.dispatch(
              sharper
                ? A.sharperProgressed({ id, run, ...p })
                : A.progressed({ id, attempt, ...p }),
            );
          },
          onPreview: (picture) => {
            if (!live()) {
              closePicture(picture);
              return;
            }
            setPreview(tables, id, picture);
            if (!sharper) store.dispatch(A.previewed({ id, attempt }));
          },
        },
        ctrl.signal,
      );
    } catch (err) {
      result = {
        outcome: "failed",
        metrics: null,
        trainingS: 0,
        ply: null,
        detail: errorText(err),
      };
    }
    if (!live()) return;
    // The practice trainer makes no splats.
    result = asJudged(result, deps.adapter.kind === "gpu");
    if (leavesSplat(result.outcome)) await keepSmallPreview(tables, id);
    else dropPreview(tables, id);
    if (!live()) return;
    if (job?.ctrl === ctrl) job = null;
    let judgement: WindowJudgement;
    try {
      judgement =
        result.outcome === "failed"
          ? failedJudgement(result)
          : deps.adapter.judge(request, result);
    } catch (err) {
      judgement = failedJudgement({ detail: errorText(err) });
    }
    if (result.ply !== null) tables.splats.set(id, result.ply);
    else tables.splats.delete(id);
    const { outcome, metrics, trainingS, timing } = result;
    const ended = { id, outcome, metrics, judgement, trainingS };
    store.dispatch(
      sharper
        ? A.sharperFinished({ ...ended, run })
        : A.windowFinished({
            ...ended,
            attempt,
            ...(timing === undefined ? {} : { timing }),
            ...(result.memoryRanOut === true ? { memoryRanOut: true } : {}),
          }),
    );
  }

  /** Starts reading a recording the person chose or dropped. */
  function chooseRecording(file: File): void {
    const s = store.getState();
    if (s.phase !== "start" && s.phase !== "census") return;
    const id = `r${nextRecording++}`;
    sides.files.clear();
    sides.inputs.clear();
    sides.plans.clear();
    sides.files.set(id, file);
    store.dispatch(A.readingStarted({ id, name: file.name }));
  }

  /**
   * Saves the package to where `pick` says (asked for in the click, before
   * this awaits anything). A cancelled pick ends quietly; any failure ends
   * in the error state, naming what became of a picked file
   * (`releaseUnusedPick`: never deleted, but the browser may have emptied
   * it). The finished stretches stay on the page either way.
   */
  async function save(pick: Promise<SaveFilePick>): Promise<void> {
    if (store.getState().save.status === "saving") return;
    store.dispatch(A.saveStarted());
    deps.onSave?.({ kind: "started" });
    const state = store.getState();
    const recording = state.recording?.name ?? "";
    const name = packageFileName(recording);
    const names = [recording, name];
    const cancelled = (): void => {
      store.dispatch(A.saveCancelled());
      deps.onSave?.({ kind: "cancelled" });
    };
    try {
      const blob = await buildPackage(state, sides, deps.logText?.());
      deps.onSave?.({ kind: "packed", bytes: blob.size });
      const picked = await pick;
      if (picked.kind === "cancelled") return cancelled();
      const download = picked.kind !== "picked";
      if (picked.kind === "picked") {
        names.push(picked.handle.name);
        await deps.write(picked.handle, blob);
      } else if (!(await deps.download(blob, name))) {
        return cancelled();
      }
      store.dispatch(A.saveSucceeded({ download }));
      deps.onSave?.({ kind: "saved", ...(download ? { download } : {}) });
    } catch (err) {
      const message = errorText(err);
      deps.onSave?.({ kind: "failed", message, names });
      const left = await releaseUnusedPick(pick, unwrittenPick);
      store.dispatch(A.saveFailed({ message, left }));
    }
  }

  function dispose(): void {
    disposed = true;
    job?.ctrl.abort();
    job = null;
    dropAllPreviews();
    listener.clearListeners();
  }

  return { store, sides, probe, chooseRecording, save, dispose };
}
