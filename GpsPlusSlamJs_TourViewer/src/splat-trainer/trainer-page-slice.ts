/**
 * The splat trainer page's state: one Redux slice for the one page. The
 * reducers own every rule of the run - which stretch trains next, when one is
 * tried again, what a stop keeps, what a save writes, how far the
 * read of a recording is and what each stretch's trainer does - so the rules
 * are testable without a page or a trainer. The recording's File, its
 * decoded inputs, preview pictures, trained splats and the running job's
 * AbortController live outside the store, in side tables keyed by the ids
 * this state holds (`trainer-page-store.ts`).
 *
 * @see trainer-page-slice.ts.md
 */

import { createSlice, type Draft, type PayloadAction } from "@reduxjs/toolkit";

import type {
  GpuProbe,
  TrainOutcome,
  TrainStage,
  TrainTiming,
  VersionName,
  WindowJudgement,
  WindowMetrics,
} from "./trainer-adapter.js";
import type { ReadRefusalCode } from "./recording-reader.js";
import type { WalkedLine } from "../splat-view/splat-package-format.js";
import {
  askedVersion,
  canCompare,
  canSharpen,
  isFinished,
  keptVersion,
  leavesSplat,
  sharperRetryHelps,
  sharperSeconds,
  type SharperVersion,
  whyNoVersion,
} from "./sharper-version.js";
import { walkResult } from "./walk-verdict.js";
import type { StretchSummary } from "./window-plan.js";

type Phase =
  "start" | "reading" | "census" | "training" | "stopped" | "done" | "refused";

type RefusalKind = "no-webgpu" | "no-adapter" | "recording";

type WindowStatus = "waiting" | "training" | "stopped" | "queued" | "done";

/** `discard` is only read, from what was kept on a device before: this page
 *  keeps every piece it finished. */
type Decision = "keep" | "discard";

/** The numbers of the recording the census card speaks about. */
interface CensusSummary {
  readonly frames: number;
  readonly skippedFrames: number;
  readonly otherSizeFrames: number;
  readonly pathM: number;
  readonly medianSpacingM: number | null;
  readonly frameWidth: number;
  readonly frameHeight: number;
  readonly depthSamples: number;
}

/** A planned stretch, with how many times the first version's steps a
 *  sharper one of it trains. */
export type NewStretch = StretchSummary & {
  readonly stepGain: number;
  /** How many of its photos are held out of training. */
  readonly holdouts: number;
};

export interface WindowState {
  readonly id: string;
  readonly index: number;
  readonly fromM: number;
  readonly toM: number;
  readonly frames: number;
  readonly status: WindowStatus;
  readonly holdouts: number;
  /** 1 for the first try; every further one adds one, whoever asked. */
  readonly attempt: number;
  /** This try is the second one after a failure, with less memory. */
  readonly lessMemory: boolean;
  /** How much more time a try gets than the very first: doubled each time the
   *  person asks for the piece again. */
  readonly timeScale: number;
  /** The try that failed said that memory ran out. */
  readonly memoryRanOut: boolean;
  /** 0 to 1 while training; 0 otherwise until done (then 1). */
  readonly progress: number;
  readonly secondsLeft: number | null;
  readonly previewEveryS: number | null;
  /** What the trainer does for this stretch while it trains; null when
   *  it does not train. */
  readonly stage: TrainStage | null;
  /** How many previews arrived for this attempt (the picture is a side table's). */
  readonly previews: number;
  readonly outcome: TrainOutcome | null;
  readonly metrics: WindowMetrics | null;
  readonly judgement: WindowJudgement | null;
  readonly trainingS: number | null;
  /** Where those seconds went, for the time a sharper version will take. */
  readonly timing: TrainTiming | null;
  /** `keep`: it is not good enough, and the person keeps it all the same. */
  readonly decision: Decision | null;
  readonly stepGain: number;
  /** The sharper version, once one was asked for. Everything above is the
   *  first version's, whatever becomes of this one. */
  readonly sharper: SharperVersion | null;
}

type GpuStatus = "probing" | GpuProbe["kind"];

export interface TrainerPageState {
  readonly phase: Phase;
  readonly refusal: {
    readonly kind: RefusalKind;
    readonly reason: string | null;
    /** The reader's code for a refusal the page words on its own. */
    readonly code?: ReadRefusalCode;
  } | null;
  readonly gpu: {
    readonly status: GpuStatus;
    /** The user chose to train on built-in graphics anyway. */
    readonly accepted: boolean;
    /**
     * "Check again": `checking` while the probe runs (the status keeps
     * what the last probe found, so the warning stays), `unchanged` when
     * it found the same again, `idle` otherwise.
     */
    readonly recheck: "idle" | "checking" | "unchanged";
  };
  readonly trainer: "practice" | "gpu";
  /** A sharper version first lines up its photos. How long that takes on this
   *  device nobody has measured, so no time that would leave it out is told. */
  readonly linesUp: boolean;
  /** How far the read of the recording is, in text entries, while it
   *  runs; `total` is 0 until the reader knows it. Null otherwise. */
  readonly read: { readonly done: number; readonly total: number } | null;
  readonly recording: {
    readonly id: string;
    readonly name: string;
    readonly census: CensusSummary | null;
    /** Where the recording was walked; null until it is read. It goes into
     *  the saved file. */
    readonly line: WalkedLine | null;
  } | null;
  readonly windows: readonly WindowState[];
  /** The stretch training now, or null. */
  readonly current: string | null;
  /** The stretches still to train, in order (never `current`, never done). */
  readonly queue: readonly string[];
  /** The stretches of this run, for how far it is: all of the walk, or those
   *  that are tried again. */
  readonly run: readonly string[];
  /** The question whether a walk that is not good enough is trained again is
   *  open: a yes lets go of what there is. */
  readonly askAgain: boolean;
  /** The person has looked at the splat they have now. */
  readonly looked: boolean;
  /**
   * The stretch the stop dialog was opened for, while it is open. A
   * stretch that finishes while the dialog is open does not start the
   * next one (`held`): Stop then stops nothing new, and Keep training
   * starts it.
   */
  readonly stopDialog: string | null;
  readonly held: boolean;
  /**
   * The sharper versions being made, while the phase stays `done`: the run
   * of the first ones is over and what it made stays usable.
   */
  readonly sharpen: {
    /** The stretch whose sharper version trains now, or null. */
    readonly current: string | null;
    readonly queue: readonly string[];
    /** The stretches of this run, for how far it is. */
    readonly asked: readonly string[];
    /** Counts the runs, so that the late answer of a stopped one is told
     *  from the run that follows it. */
    readonly run: number;
    /** The last ones ended because the person stopped them. */
    readonly stopped: boolean;
  };
  readonly save: {
    readonly status: "idle" | "saving" | "saved" | "failed";
    readonly error: string | null;
    /** The last successful save only started a download: whether the
     *  browser kept the file, no page is told. */
    readonly download: boolean;
    /** After a failed save, what became of the file the person picked
     *  (`releaseUnusedPick`'s sentence), or null when none was picked. */
    readonly left: string | null;
  };
}

export const initialTrainerPageState = (
  trainer: TrainerPageState["trainer"],
  linesUp = false,
): TrainerPageState => ({
  phase: "start",
  refusal: null,
  gpu: { status: "probing", accepted: false, recheck: "idle" },
  trainer,
  linesUp,
  read: null,
  recording: null,
  windows: [],
  current: null,
  queue: [],
  run: [],
  askAgain: false,
  looked: false,
  stopDialog: null,
  held: false,
  sharpen: { current: null, queue: [], asked: [], run: 0, stopped: false },
  save: {
    status: "idle",
    error: null,
    download: false,
    left: null,
  },
});

/** Stretch numbers as people count them. */
export const stretchNo = (w: Pick<WindowState, "index">): number => w.index + 1;

function freshWindow(p: NewStretch): WindowState {
  return {
    id: p.id,
    index: p.index,
    fromM: p.fromM,
    toM: p.toM,
    frames: p.frames,
    status: "waiting",
    holdouts: p.holdouts,
    attempt: 1,
    lessMemory: false,
    timeScale: 1,
    memoryRanOut: false,
    progress: 0,
    secondsLeft: null,
    previewEveryS: null,
    stage: null,
    previews: 0,
    outcome: null,
    metrics: null,
    judgement: null,
    trainingS: null,
    timing: null,
    decision: null,
    stepGain: p.stepGain,
    sharper: null,
  };
}

type S = Draft<TrainerPageState>;
type WindowDraft = Draft<WindowState>;

const windowOf = (s: S, id: string): WindowDraft | undefined =>
  s.windows.find((w) => w.id === id);

const isRunning = (s: S, id: string, attempt: number): boolean =>
  s.current === id && windowOf(s, id)?.attempt === attempt;

const finite01 = (x: number): number | null =>
  Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : null;

const finiteOrNull = (x: number | null): number | null =>
  x !== null && Number.isFinite(x) && x >= 0 ? x : null;

/** Takes the next queued stretch, or ends the run when none is left. */
function startNext(s: S): void {
  const id = s.queue.shift();
  const w = id === undefined ? undefined : windowOf(s, id);
  if (w === undefined) {
    s.current = null;
    s.queue = [];
    s.phase = "done";
    return;
  }
  s.current = w.id;
  w.status = "training";
  w.progress = 0;
  w.secondsLeft = null;
  w.previewEveryS = null;
  w.stage = "loading";
  w.previews = 0;
}

/** Takes the next stretch whose sharper version was asked for, if any. */
function startNextSharper(s: S): void {
  const id = s.sharpen.queue.shift() ?? null;
  s.sharpen.current = id;
  const next = id === null ? undefined : windowOf(s, id)?.sharper;
  if (next === undefined || next === null) return;
  s.sharpen.run += 1;
  next.status = "training";
  next.stage = "loading";
}

/** The sharper version that run `run` of stretch `id` trains now. */
const sharpening = (s: S, id: string, run: number) =>
  s.sharpen.current === id && s.sharpen.run === run
    ? windowOf(s, id)?.sharper
    : undefined;

function markUnsaved(s: S): void {
  if (s.save.status === "saved") {
    s.save = { ...s.save, status: "idle", error: null, left: null };
  }
}

/** Puts a stretch that is over back in the queue, for one more try. */
function queueAgain(s: S, w: WindowDraft): void {
  w.attempt += 1;
  w.status = "queued";
  w.stage = null;
  w.progress = 0;
  w.secondsLeft = null;
  w.previewEveryS = null;
  w.previews = 0;
  w.outcome = null;
  w.metrics = null;
  w.judgement = null;
  w.trainingS = null;
  w.timing = null;
  w.decision = null;
  w.memoryRanOut = false;
  s.queue.push(w.id);
}

/** A run for `again` alone, which the person asked for: with twice the time.
 *  A piece that needed less memory gets no more now: running out again could
 *  take the tab down, and the finished pieces with it. */
function runAgain(s: S, again: readonly WindowDraft[]): void {
  for (const w of again) {
    queueAgain(s, w);
    w.timeScale *= 2;
    w.sharper = null;
  }
  s.run = again.map((w) => w.id);
  s.phase = "training";
  startNext(s);
}

const canTrain = (s: S): boolean =>
  s.gpu.status === "ready" || (s.gpu.status === "integrated" && s.gpu.accepted);

const STAGES: readonly TrainStage[] = [
  "loading",
  "lining-up",
  "preparing",
  "training",
  "checking",
];

const trainerPageSlice = createSlice({
  name: "splatTrainer",
  initialState: initialTrainerPageState("gpu"),
  reducers: {
    probeFinished: {
      prepare: (kind: GpuProbe["kind"], detail: string | null = null) => ({
        payload: { kind, detail },
      }),
      reducer(
        s,
        a: PayloadAction<{ kind: GpuProbe["kind"]; detail: string | null }>,
      ) {
        const { kind, detail } = a.payload;
        const rechecked = s.gpu.recheck === "checking";
        s.gpu.recheck =
          rechecked && s.gpu.status === kind ? "unchanged" : "idle";
        s.gpu.status = kind;
        const cannotRun = kind === "no-webgpu" || kind === "no-adapter";
        if (cannotRun && s.phase !== "refused") {
          s.phase = "refused";
          s.refusal = { kind, reason: detail };
        }
      },
    },
    recheckRequested(s) {
      s.gpu.recheck = "checking";
    },
    integratedAccepted(s) {
      s.gpu.accepted = true;
    },
    readingStarted(s, a: PayloadAction<{ id: string; name: string }>) {
      if (s.phase !== "start" && s.phase !== "census") return;
      s.phase = "reading";
      const { id, name } = a.payload;
      s.recording = { id, name, census: null, line: null };
      s.read = { done: 0, total: 0 };
      s.windows = [];
    },
    /** The reader's count; only forward, only for the read that runs. */
    readProgressed(
      s,
      a: PayloadAction<{ id: string; done: number; total: number }>,
    ) {
      const p = a.payload;
      if (s.phase !== "reading" || s.recording?.id !== p.id || s.read === null)
        return;
      if (!Number.isFinite(p.done) || !Number.isFinite(p.total)) return;
      if (!(p.total > 0)) return;
      const done = Math.min(p.total, Math.max(s.read.done, p.done, 0));
      s.read = { done, total: p.total };
    },
    readFinished(
      s,
      a: PayloadAction<{
        id: string;
        census: CensusSummary;
        line: WalkedLine;
        windows: readonly NewStretch[];
      }>,
    ) {
      if (s.phase !== "reading" || s.recording?.id !== a.payload.id) return;
      s.read = null;
      if (a.payload.windows.length === 0) {
        s.phase = "refused";
        s.refusal = {
          kind: "recording",
          reason: "This recording has no photos with a camera position.",
        };
        return;
      }
      s.recording.census = a.payload.census;
      s.recording.line = a.payload.line as Draft<WalkedLine>;
      s.windows = a.payload.windows.map(freshWindow) as WindowDraft[];
      s.phase = "census";
    },
    readRefused(
      s,
      a: PayloadAction<{ id: string; reason: string; code?: ReadRefusalCode }>,
    ) {
      if (s.phase !== "reading" || s.recording?.id !== a.payload.id) return;
      s.read = null;
      s.phase = "refused";
      s.refusal =
        a.payload.code === undefined
          ? { kind: "recording", reason: a.payload.reason }
          : {
              kind: "recording",
              reason: a.payload.reason,
              code: a.payload.code,
            };
    },
    /** Back to the drop area: from a census, a recording refusal, or a run that
     *  gave nothing. */
    anotherRecordingChosen(s) {
      const fromRecordingRefusal =
        s.phase === "refused" && s.refusal?.kind === "recording";
      const nothingMade = s.phase === "done" && !s.windows.some(isFinished);
      if (s.phase !== "census" && !fromRecordingRefusal && !nothingMade) return;
      const keep = { gpu: s.gpu, trainer: s.trainer };
      Object.assign(s, initialTrainerPageState(keep.trainer), {
        gpu: keep.gpu,
      });
    },
    trainingStarted(s) {
      if (s.phase !== "census" || !canTrain(s)) return;
      s.phase = "training";
      s.queue = s.windows.map((w) => w.id);
      s.run = [...s.queue];
      startNext(s);
    },
    progressed(
      s,
      a: PayloadAction<{
        id: string;
        attempt: number;
        fraction: number;
        secondsLeft: number | null;
        previewEveryS: number | null;
        stage: TrainStage;
      }>,
    ) {
      const p = a.payload;
      if (!isRunning(s, p.id, p.attempt)) return;
      const w = windowOf(s, p.id);
      if (w !== undefined && STAGES.includes(p.stage)) w.stage = p.stage;
      const fraction = finite01(p.fraction);
      if (w === undefined || fraction === null) return;
      w.progress = Math.max(w.progress, fraction);
      w.secondsLeft = finiteOrNull(p.secondsLeft);
      w.previewEveryS = finiteOrNull(p.previewEveryS);
    },
    previewed(s, a: PayloadAction<{ id: string; attempt: number }>) {
      if (!isRunning(s, a.payload.id, a.payload.attempt)) return;
      const w = windowOf(s, a.payload.id);
      if (w !== undefined) w.previews += 1;
    },
    windowFinished(
      s,
      a: PayloadAction<{
        id: string;
        attempt: number;
        outcome: TrainOutcome;
        metrics: WindowMetrics | null;
        judgement: WindowJudgement;
        trainingS: number;
        timing?: TrainTiming;
        memoryRanOut?: true;
      }>,
    ) {
      const p = a.payload;
      if (p.outcome === "cancelled" || !isRunning(s, p.id, p.attempt)) return;
      const w = windowOf(s, p.id);
      if (w === undefined) return;
      const finished = leavesSplat(p.outcome);
      if (!finished && !w.lessMemory && p.judgement.retryHelps !== false) {
        // Once more by itself, before the others, with less memory.
        queueAgain(s, w);
        s.queue.unshift(...s.queue.splice(-1));
        w.lessMemory = true;
        w.memoryRanOut = p.memoryRanOut === true;
        if (s.stopDialog === null) startNext(s);
        else {
          s.current = null;
          s.held = true;
        }
        return;
      }
      w.status = "done";
      w.memoryRanOut = !finished && p.memoryRanOut === true;
      w.progress = 1;
      w.secondsLeft = null;
      w.previewEveryS = null;
      w.stage = null;
      w.outcome = p.outcome;
      w.metrics = p.metrics;
      w.judgement = { ...p.judgement, reasons: [...p.judgement.reasons] };
      w.trainingS = Number.isFinite(p.trainingS) ? p.trainingS : null;
      w.timing =
        p.timing ??
        (w.trainingS === null ? null : { stepsS: w.trainingS, otherS: 0 });
      w.decision = null;
      // A stretch finished after a save is not in that file.
      if (finished) markUnsaved(s);
      if (s.stopDialog !== null) {
        s.current = null;
        s.held = true;
        return;
      }
      startNext(s);
    },
    stopAsked(s) {
      if (s.phase === "training" && s.current !== null) {
        s.stopDialog = s.current;
      }
    },
    stopDismissed(s) {
      s.stopDialog = null;
      if (s.held) {
        s.held = false;
        startNext(s);
      }
    },
    /** Stops only the stretch the dialog was opened for. */
    stopConfirmed(s, a: PayloadAction<{ id: string }>) {
      if (s.stopDialog === null || s.stopDialog !== a.payload.id) return;
      s.stopDialog = null;
      s.held = false;
      s.phase = "stopped";
      const w = s.current === null ? undefined : windowOf(s, s.current);
      if (w !== undefined && w.id === a.payload.id) {
        w.status = "stopped";
        w.progress = 0;
        w.previews = 0;
        w.secondsLeft = null;
        w.previewEveryS = null;
        w.stage = null;
        s.queue.unshift(w.id);
      }
      s.current = null;
      if (s.queue.length === 0) s.phase = "done";
    },
    continued(s) {
      if (s.phase !== "stopped") return;
      for (const id of s.queue) {
        const w = windowOf(s, id);
        if (w?.status === "stopped") w.status = "waiting";
      }
      s.phase = "training";
      startNext(s);
    },
    /** Tries the stretches again that failed two times. What there is of the
     *  walk stays. */
    missingAsked(s) {
      if (s.phase !== "done" || s.sharpen.current !== null || !canTrain(s))
        return;
      const missing = s.windows.filter(isMissing);
      if (missing.length > 0) runAgain(s, missing);
    },
    /** Opens the question; nothing is let go of yet. */
    trainAgainAsked(s) {
      if (canTrainAgain(s)) s.askAgain = true;
    },
    trainAgainDismissed(s) {
      s.askAgain = false;
    },
    /** The yes: trains the stretches again that are not good enough. */
    trainAgainConfirmed(s) {
      if (!s.askAgain) return;
      s.askAgain = false;
      if (!canTrainAgain(s) || !canTrain(s)) return;
      s.looked = false;
      markUnsaved(s);
      runAgain(s, s.windows.filter(isPoor));
    },
    lookedAt(s) {
      s.looked = true;
    },
    /** Asks for a sharper version of the walk, where one is offered: of every
     *  stretch that has none, one after the other. */
    sharperAsked(s) {
      if (!sharperOffered(s) || !canTrain(s)) return;
      const asked = s.windows.filter(canSharpen);
      for (const w of asked)
        w.sharper = askedVersion(w.lessMemory) as Draft<SharperVersion>;
      s.sharpen.queue = asked.map((w) => w.id);
      s.sharpen.asked = [...s.sharpen.queue];
      s.sharpen.stopped = false;
      startNextSharper(s);
    },
    sharperProgressed(
      s,
      a: PayloadAction<{
        id: string;
        run: number;
        fraction: number;
        secondsLeft: number | null;
        stage: TrainStage;
      }>,
    ) {
      const p = a.payload;
      const v = sharpening(s, p.id, p.run);
      if (v === undefined || v === null) return;
      if (STAGES.includes(p.stage)) v.stage = p.stage;
      const fraction = finite01(p.fraction);
      if (fraction === null) return;
      v.progress = Math.max(v.progress, fraction);
      v.secondsLeft = finiteOrNull(p.secondsLeft);
    },
    /** Ends the sharper version that trains, with one to choose or with why
     *  there is none, and starts the next. */
    sharperFinished(
      s,
      a: PayloadAction<{
        id: string;
        run: number;
        outcome: TrainOutcome;
        metrics: WindowMetrics | null;
        judgement: WindowJudgement;
        trainingS: number;
      }>,
    ) {
      const p = a.payload;
      const v = sharpening(s, p.id, p.run);
      if (v === undefined || v === null) return;
      if (
        !leavesSplat(p.outcome) &&
        !v.lessMemory &&
        p.judgement.retryHelps !== false
      ) {
        v.lessMemory = true;
        v.progress = 0;
        v.secondsLeft = null;
        v.stage = "loading";
        s.sharpen.run += 1;
        return;
      }
      v.why = whyNoVersion(p.outcome, p.judgement);
      v.status = v.why === null ? "ready" : "failed";
      v.retryHelps = sharperRetryHelps(p.outcome, p.judgement);
      v.stage = null;
      v.secondsLeft = null;
      if (v.status === "ready") {
        v.progress = 1;
        v.metrics = p.metrics;
        v.judgement = { ...p.judgement, reasons: [...p.judgement.reasons] };
        v.trainingS = finiteOrNull(p.trainingS);
      }
      startNextSharper(s);
    },
    /** Lets go of the sharper versions that are not finished, and of nothing
     *  else. */
    sharperStopped(s) {
      if (s.sharpen.current === null) return;
      for (const id of [s.sharpen.current, ...s.sharpen.queue]) {
        const w = windowOf(s, id);
        if (w !== undefined) w.sharper = null;
      }
      s.sharpen.current = null;
      s.sharpen.queue = [];
      s.sharpen.stopped = true;
    },
    /** One choice for the whole walk: a stretch without a sharper version
     *  keeps its first. */
    versionChosen(s, a: PayloadAction<{ version: VersionName }>) {
      if (!canChoose(s)) return;
      for (const w of s.windows) {
        if (w.sharper === null || !canCompare(w)) continue;
        const before = keptVersion(w);
        w.sharper.choice = a.payload.version;
        if (keptVersion(w) !== before) markUnsaved(s);
      }
      s.looked = true;
    },
    saveStarted(s) {
      s.save = { ...s.save, status: "saving", error: null, left: null };
    },
    /** The file is written. A walk that is not good enough is thereby kept. */
    saveSucceeded(s, a: PayloadAction<{ download?: boolean }>) {
      if (needsDecision(s))
        for (const w of s.windows) if (isPoor(w)) w.decision = "keep";
      s.save = {
        status: "saved",
        error: null,
        download: a.payload.download === true,
        left: null,
      };
    },
    saveFailed(s, a: PayloadAction<{ message: string; left?: string | null }>) {
      s.save = {
        ...s.save,
        status: "failed",
        error: a.payload.message,
        left: a.payload.left ?? null,
      };
    },
    saveCancelled(s) {
      s.save = { ...s.save, status: "idle", error: null, left: null };
    },
  },
});

/** It failed for good: there is no splat of this part of the walk. */
export const isMissing = (
  w: Pick<WindowState, "status" | "outcome">,
): boolean => w.status === "done" && !isFinished(w);

/** Finished, and not good enough. */
const isPoor = (
  w: Pick<WindowState, "status" | "outcome" | "judgement">,
): boolean => isFinished(w) && w.judgement?.verdict === "poor";

/** The verdict on the walk as it would be saved; null before there is one. */
const walkVerdict = (s: TrainerPageState) =>
  walkResult(s.windows)?.judgement?.verdict ?? null;

/** The walk came out not good enough: it may be trained again. */
export const canTrainAgain = (s: TrainerPageState): boolean =>
  s.phase === "done" &&
  s.sharpen.current === null &&
  walkVerdict(s) === "poor" &&
  s.windows.some(isPoor);

/** The walk is not good enough and nobody said to keep it. */
export const needsDecision = (s: TrainerPageState): boolean =>
  canTrainAgain(s) && s.windows.some((w) => isPoor(w) && w.decision === null);

/** There are two versions of the walk to choose between. Not while the rest of
 *  a stopped run still waits: "Make it sharper" goes on with that. */
export const canChoose = (s: TrainerPageState): boolean =>
  s.phase === "done" &&
  s.sharpen.current === null &&
  !s.sharpen.stopped &&
  s.windows.some(canCompare);

/** The version the person chose for the walk; null while they have not. */
export const chosenVersion = (s: TrainerPageState): VersionName | null =>
  s.windows.find(canCompare)?.sharper?.choice ?? null;

/** A sharper version waits for a choice; the first one counts until then. */
export const mustChoose = (s: TrainerPageState): boolean =>
  canChoose(s) && chosenVersion(s) === null;

/** "Make it sharper" is offered: one way per case, so not for a walk that is
 *  not good enough, nor beside a choice. */
export const sharperOffered = (s: TrainerPageState): boolean =>
  s.phase === "done" &&
  s.sharpen.current === null &&
  walkVerdict(s) !== "poor" &&
  chosenVersion(s) === null &&
  !canChoose(s) &&
  s.windows.some(canSharpen);

export const trainerPageActions = trainerPageSlice.actions;
export const trainerPageReducer = trainerPageSlice.reducer;

/* ---------- selectors (plain functions of the state) ---------- */

export const currentWindow = (s: TrainerPageState): WindowState | undefined =>
  s.current === null ? undefined : s.windows.find((w) => w.id === s.current);

/** What a save writes, and what the viewer shows: every finished stretch. */
export const windowsInFile = (s: TrainerPageState): WindowState[] =>
  s.windows.filter(isFinished);

/** Seconds a sharper version of the walk takes, or null when nothing measured
 *  a part of it, lining up the photos included. */
export const sharperTakes = (s: TrainerPageState): number | null =>
  sharpeningSeconds(s, s.windows.filter(canSharpen));

/** Seconds the sharper versions of `windows` take together, or null when
 *  one of them is not known. */
function sharpeningSeconds(
  s: TrainerPageState,
  windows: readonly WindowState[],
): number | null {
  if (s.linesUp) return null;
  let sum = 0;
  for (const w of windows) {
    const takes = sharperSeconds(w);
    if (takes === null) return null;
    sum += takes;
  }
  return windows.length === 0 ? null : sum;
}

/** Seconds until the sharper versions asked for are done: the trainer's own
 *  estimate for the one that trains once it has one, this device's time for
 *  the first versions otherwise. Null when none trains or none is known. */
export function secondsLeftInSharpening(s: TrainerPageState): number | null {
  const cur = s.windows.find((w) => w.id === s.sharpen.current);
  if (cur === undefined) return null;
  const whole = s.linesUp ? null : sharperSeconds(cur);
  const left =
    cur.sharper?.secondsLeft ??
    (whole === null ? null : whole * (1 - (cur.sharper?.progress ?? 0)));
  const waiting = s.windows.filter((w) => s.sharpen.queue.includes(w.id));
  const rest = waiting.length === 0 ? 0 : sharpeningSeconds(s, waiting);
  return left === null || rest === null ? null : left + rest;
}

/** Whether closing the page would lose something: a run, a finished stretch
 *  or a chosen version that no save holds, or a sharper version nobody chose
 *  about (a save made before holds the first one). */
export const wouldBeLost = (s: TrainerPageState): boolean =>
  s.phase === "training" ||
  s.sharpen.current !== null ||
  (chosenVersion(s) === null && s.windows.some(canCompare)) ||
  (windowsInFile(s).length > 0 && s.save.status !== "saved");

/** How far the run is over all its stretches, 0 to 1: every one trains the
 *  same steps, however long it is. 0 when none runs. */
export function runFraction(s: TrainerPageState): number {
  const sharper = s.sharpen.current !== null;
  const ids = sharper ? s.sharpen.asked : s.run;
  const parts = s.windows
    .filter((w) => ids.includes(w.id))
    .map((w) => {
      if (!sharper) return w.status === "done" ? 1 : w.progress;
      const status = w.sharper?.status;
      return status === "ready" || status === "failed"
        ? 1
        : (w.sharper?.progress ?? 0);
    });
  return parts.length === 0
    ? 0
    : parts.reduce((a, b) => a + b, 0) / parts.length;
}

/**
 * Seconds the whole run still needs: the training stretch's own estimate
 * plus, for each queued stretch, the average time a finished stretch took, or
 * the training stretch's projected total before any finished: every stretch
 * trains the same steps. Null while the trainer has not measured yet, and
 * never NaN or Infinity.
 */
export function secondsLeftInRun(s: TrainerPageState): number | null {
  const cur = currentWindow(s);
  if (cur?.secondsLeft === null || cur === undefined) return null;
  if (s.queue.length === 0) return cur.secondsLeft;
  const took = s.windows.filter(isFinished).flatMap((w) => w.trainingS ?? []);
  const each =
    took.length > 0
      ? took.reduce((a, b) => a + b, 0) / took.length
      : cur.progress > 0.02 && cur.progress < 1
        ? cur.secondsLeft / (1 - cur.progress)
        : null;
  if (each === null) return null;
  const total = cur.secondsLeft + each * s.queue.length;
  return Number.isFinite(total) ? total : null;
}
