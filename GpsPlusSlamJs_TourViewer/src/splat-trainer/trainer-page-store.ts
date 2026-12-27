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
import {
  failedJudgement,
  type TrainerAdapter,
  type TrainRequest,
  type WindowJudgement,
  type WindowTrainResult,
} from "./trainer-adapter.js";
import {
  attemptTimeScale,
  currentWindow,
  initialTrainerPageState,
  trainerPageActions as A,
  trainerPageReducer,
  type TrainerPageState,
  windowsInFile,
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
  /** Reads a recording, reporting entries read of the total. */
  readonly read: (
    file: Blob,
    onProgress: ReadProgress,
  ) => Promise<SplatInputsRead>;
  readonly plan: WindowPlanner;
  /** The walked line through the photos (`walked-line.ts`). */
  readonly line: (captures: SplatInputs["captures"]) => WalkedLine;
  /** Writes the saved file into a picked handle. */
  readonly write: (handle: FileSystemFileHandle, blob: Blob) => Promise<void>;
  /** Saves without a picked handle; false when the person cancelled. */
  readonly download: (blob: Blob, name: string) => Promise<boolean>;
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

/** What lives beside the store, keyed by recording or stretch id. */
export interface TrainerSideTables {
  readonly files: Map<string, Blob>;
  readonly inputs: Map<string, SplatInputs>;
  /** The planned windows of each recording, with their frame lists. */
  readonly plans: Map<string, readonly PlannedWindow[]>;
  /** The newest picture of each stretch's current attempt. */
  readonly previews: Map<string, CanvasImageSource>;
  /** A finished stretch's look encoded at the loupe's size, decoded only
   *  while the loupe shows it. */
  readonly sharpLooks: Map<string, Blob>;
  readonly splats: Map<string, Blob>;
}

/** What a failed save says of the file the person picked: the browser
 *  empties it as the dialog returns, and a new file and a replaced one
 *  cannot be told apart, so this must be true of both. */
const unwrittenPick = (name: string): string =>
  `The file "${name}" you picked was not written, and may now be empty.`;

const errorText = (err: unknown): string =>
  err instanceof Error ? err.message : String(err);

const runKeyOf = (s: TrainerPageState): string | null => {
  const w = currentWindow(s);
  return w === undefined ? null : `${w.id}#${w.attempt}`;
};

export function createTrainerPageStore(deps: TrainerPageDeps) {
  const listener = createListenerMiddleware<TrainerPageState>();
  const store = configureStore({
    reducer: trainerPageReducer,
    preloadedState: initialTrainerPageState(deps.adapter.kind),
    middleware: (getDefault) => getDefault().prepend(listener.middleware),
  });
  const sides: TrainerSideTables = {
    files: new Map(),
    inputs: new Map(),
    plans: new Map(),
    previews: new Map(),
    sharpLooks: new Map(),
    splats: new Map(),
  };
  let job: { key: string; ctrl: AbortController } | null = null;

  /** A new look for a stretch; the look it replaces is closed, and a
   *  sharp copy kept of an earlier attempt is let go. */
  function setPreview(id: string, picture: CanvasImageSource): void {
    const old = sides.previews.get(id);
    if (old !== picture) closePicture(old);
    sides.previews.set(id, picture);
    sides.sharpLooks.delete(id);
  }

  function dropPreview(id: string): void {
    closePicture(sides.previews.get(id));
    sides.previews.delete(id);
    sides.sharpLooks.delete(id);
  }

  function dropAllPreviews(): void {
    for (const id of [...sides.previews.keys()]) dropPreview(id);
  }

  /**
   * Swaps a finished stretch's full-size look for what `keepLook` keeps
   * of it (a small picture, and a sharp copy for the loupe); a look that
   * cannot be kept is let go. A look replaced or dropped meanwhile is
   * left alone, and the copy made of it closed.
   */
  async function keepSmallPreview(id: string): Promise<void> {
    const big = sides.previews.get(id);
    if (big === undefined || deps.keepLook === undefined) return;
    let kept: KeptLook | null;
    try {
      kept = await deps.keepLook(big);
    } catch {
      kept = null;
    }
    if (sides.previews.get(id) !== big) {
      if (kept !== null && kept.small !== big) closePicture(kept.small);
      return;
    }
    if (kept === null) {
      dropPreview(id);
      return;
    }
    setPreview(id, kept.small);
    if (kept.sharp !== null) sides.sharpLooks.set(id, kept.sharp);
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
          windows: planned.map(summaryOf),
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
    },
  });

  /** Keeps exactly one job running, for the state's training stretch. */
  listener.startListening({
    predicate: (_action, cur, prev) => runKeyOf(cur) !== runKeyOf(prev),
    effect: (_action, api) => {
      const state = api.getState();
      const key = runKeyOf(state);
      if (job !== null && job.key !== key) {
        job.ctrl.abort();
        job = null;
      }
      for (const w of state.windows) {
        if (w.status === "stopped" || w.status === "queued") dropPreview(w.id);
      }
      const w = currentWindow(state);
      const recording = state.recording;
      if (key === null || w === undefined || recording === null || job !== null)
        return;
      const inputs = sides.inputs.get(recording.id);
      const planned = sides.plans.get(recording.id)?.find((p) => p.id === w.id);
      const file = sides.files.get(recording.id);
      if (inputs === undefined || planned === undefined || file === undefined)
        return;
      const ctrl = new AbortController();
      job = { key, ctrl };
      dropPreview(w.id);
      const request: TrainRequest = {
        window: planned,
        attempt: w.attempt,
        timeScale: attemptTimeScale(w.attempt),
        inputs,
        recording: file,
      };
      void runJob(request, ctrl);
    },
  });

  async function runJob(
    request: TrainRequest,
    ctrl: AbortController,
  ): Promise<void> {
    const { id } = request.window;
    const attempt = request.attempt;
    const live = (): boolean => !ctrl.signal.aborted && !disposed;
    let result: WindowTrainResult;
    try {
      result = await deps.adapter.trainWindow(
        request,
        {
          onProgress: (p) => {
            if (live()) store.dispatch(A.progressed({ id, attempt, ...p }));
          },
          onPreview: (picture) => {
            if (!live()) {
              closePicture(picture);
              return;
            }
            setPreview(id, picture);
            store.dispatch(A.previewed({ id, attempt }));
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
    await keepSmallPreview(id);
    if (!live()) return;
    if (job?.ctrl === ctrl) job = null;
    // A cancel nobody asked for (the signal was not aborted) is a trainer
    // that gave up: judged like a failure, so the run goes on.
    if (result.outcome === "cancelled") {
      result = { ...result, outcome: "failed", ply: null };
    }
    let judgement: WindowJudgement;
    try {
      judgement =
        result.outcome === "failed"
          ? failedJudgement(result)
          : deps.adapter.judge(request, result);
    } catch (err) {
      judgement = failedJudgement({ detail: errorText(err) });
    }
    if (result.ply !== null) sides.splats.set(id, result.ply);
    else sides.splats.delete(id);
    store.dispatch(
      A.windowFinished({
        id,
        attempt,
        outcome: result.outcome,
        metrics: result.metrics,
        judgement,
        trainingS: result.trainingS,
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
      const blob = await buildPackage(state, sides.splats);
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
      store.dispatch(
        A.saveSucceeded({ count: windowsInFile(state).length, download }),
      );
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
