/**
 * One run of the live page, from the chosen file to its end: reads the
 * recording, hands the pieces of its walk to the trainer's worker, one after
 * the other, and passes on what comes back to the store, the view and the log.
 * It holds the splats that can be saved and, during AR, the latest one
 * awaiting display.
 *
 * @see live-run.ts.md
 */

import { jobForCard } from "../splat-trainer/gpu-trainer.js";
import { pieceMeasurements } from "../splat-trainer/piece-measurements.js";
import type { PlacePiece } from "../splat-trainer/piece-positions.js";
import type {
  ReadProgress,
  SplatInputs,
  SplatInputsRead,
} from "../splat-trainer/recording-reader.js";
import type { GpuProbe } from "../splat-trainer/trainer-adapter.js";
import type { TrainerSettings } from "../splat-trainer/trainer-defaults.js";
import {
  type PlannedWindow,
  type StretchSummary,
  summaryOf,
  type WindowPlanner,
} from "../splat-trainer/window-plan.js";
import type { SplatPackageRead } from "../splat-view/read-splat-package.js";
import type { WalkedLine } from "../splat-view/splat-package-format.js";
import { createCourse, type RequestAr } from "./ar-course.js";
import { bothScores, createRunNumbers } from "./live-log.js";
import type { FoundPart, FoundRun, KeptSplat } from "./kept-run.js";
import { type RunSource, type RunStart } from "./kept-run-format.js";
import {
  createLiveFiles,
  type LackingPiece,
  type LiveFilesDeps,
  type MadePiece,
  type SplatFiles,
} from "./live-files.js";
import { posesFile } from "./poses-file.js";
import { recordingRefusal } from "./live-refusals.js";
import {
  busyAr,
  canSave,
  canSharpen,
  canSwitch,
  isOver,
  liveActions as A,
  type LiveState,
  nextPiece,
  preparedOf,
  otherOf,
  showsAtReturn,
  unsaved,
  type Which,
} from "./live-slice.js";
import type { LiveSwitches } from "./live-switches.js";
import type { FromLive, LiveSetup, RunCarry, ToLive } from "./live-trainer.js";
import type { LiveView } from "./live-view.js";
import type { RunKeeper } from "./run-keeper.js";
import { longerPlan, REUSE, sharpenMs } from "./run-plan.js";
import { within } from "../splat-viewer/time-limit.js";
import { nextTimeLeft, NO_TIME, type TimeLeft } from "./time-left.js";
import {
  FEWEST_STEPS,
  GUESS,
  leftMs,
  measured,
  minutesOf,
  type PaceStore,
  pieceMs,
} from "./walk-time.js";

/** The parts of the Worker the run uses. */
export interface LiveWorker {
  postMessage(message: ToLive): void;
  terminate(): void;
  onmessage: ((event: { readonly data: FromLive }) => void) | null;
  onerror: ((event: { readonly message?: string }) => void) | null;
}

export interface LiveRunDeps extends Pick<
  LiveFilesDeps,
  "toSpz" | "forEditor" | "join" | "joinMost"
> {
  readonly store: {
    getState(): LiveState;
    dispatch(action: ReturnType<(typeof A)[keyof typeof A]>): unknown;
  };
  readonly settings: TrainerSettings;
  readonly switches: LiveSwitches;
  readonly spawn: () => LiveWorker;
  readonly probe: () => Promise<GpuProbe>;
  readonly read: (
    file: Blob,
    onProgress: ReadProgress,
  ) => Promise<SplatInputsRead>;
  /** The chosen file as one that is quick to read; never rejects. */
  readonly takeIn: (file: Blob) => Promise<Blob>;
  readonly readPhotos: (
    file: Blob,
    entries: readonly string[],
  ) => Promise<readonly Blob[]>;
  readonly plan: WindowPlanner;
  readonly line: (captures: SplatInputs["captures"]) => WalkedLine;
  readonly decode: (photo: Blob) => Promise<ImageBitmap>;
  /** Makes the view; throws where it cannot be made. */
  readonly makeView: (hooks: {
    readonly onMoving: (moving: boolean) => void;
    readonly onGap: (ms: number) => void;
  }) => LiveView;
  /** Gives the photos' corrected positions; absent, the recorded ones are
   *  trained on, whatever is stored. */
  readonly place?: PlacePiece;
  readonly log: {
    begin(): void;
    resume(earlier: string): void;
    line(text: string, keep?: boolean): void;
    text(): string;
  };
  /** Keeps the run in the browser while it goes on; absent, nothing of it
   *  is stored, and nothing comes back. */
  readonly keeper?: RunKeeper;
  /** A splat of this scan is whole in a file: the browser's copy of the scan
   *  is needed no more. */
  readonly scanDone?: (scan: string) => Promise<void>;
  /** The times this device took before; absent, every walk begins with a
   *  guess. */
  readonly pace?: PaceStore;
  readonly now: () => number;
}

export interface LiveRun {
  /** `scan`: the scan of this phone the file is of. */
  open(file: Blob & { readonly name?: string }, scan?: string): Promise<void>;
  /** Looks once more for a run of an earlier visit where another tab had one, or
   *  there was none; nothing beside a run. */
  lookAgain(): Promise<void>;
  /** The recording's file name, also of a run that came back. */
  name(): string;
  /** A walk of several pieces was read: which are made. */
  choose(pieces: "all" | "first"): void;
  /** Goes on with the run that came back. */
  resume(): Promise<void>;
  /** Holds the training until `goOn`. */
  pause(): void;
  goOn(): void;
  /** A few steps more, then the end of the piece, and the next one; only while
   *  it is paused. A piece that came back ends as it is. */
  goodEnough(): void;
  /** Goes on with the finished splat of one piece, in a longer plan that makes
   *  it sharper; only where the store offers it. The first splat stays. */
  sharpen(): Promise<void>;
  /** Shows the other one of the first splat and the sharper one, and saves and
   *  exports it from now on. */
  switchSplat(): void;
  /** The page is out of sight, and may be dropped there. */
  hidden(): void;
  /** What `pack` gave last is in the person's hands. Of two splats it is the
   *  shown one, and what is stored goes only once both are. */
  saved(): void;
  startAr(request: RequestAr): Promise<void>;
  /** The package of all that can be saved, or null without it. It holds the
   *  PLY where no SPZ could be made. */
  pack(): Promise<Blob> | null;
  /** The splats of a run that is over as files for an editor, or null without
   *  any. */
  files(): Promise<SplatFiles> | null;
  /** Something else takes the picture: the view goes, the run stays as it is. */
  stepAside(): void;
  /** The view is there again, with the newest splat; never rejects. A piece
   *  that has yet to begin brings its own. */
  comeForward(): Promise<void>;
  /** All that can be saved now, to be walked through; null without any. */
  walk(): SplatPackageRead | null;
  /** The view's memory was taken back: the training ends too. */
  pictureLost(): void;
  dispose(): void;
}

const errorText = (err: unknown): string =>
  err instanceof Error ? err.message : String(err);
const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;
/** Longer than a slow phone takes to show a splat, ms of seen time. One that
 *  never comes must not keep the start page for good. */
const SHOW_MS = 30_000;

/** Where the times of a piece count from. */
const countFrom = (at: number, work: number) => ({
  ...{ at, work, step: 0, linedUp: false, preparingMs: 0 },
  /** The page was out of sight meanwhile. */
  unseen: false,
});

/** The stored recording gave no answer just now. */
class UnreadError extends Error {}

/** What the pieces that were not begun are made of. */
interface Walk {
  readonly file: Blob;
  readonly inputs: SplatInputs;
  readonly pieces: readonly PlannedWindow[];
  readonly settings: TrainerSettings;
}

export function createLiveRun(deps: LiveRunDeps): LiveRun {
  const { store, log, settings, now, keeper } = deps;
  const setup: LiveSetup = {
    switches: deps.switches,
    ...(settings.maxSplats === undefined
      ? {}
      : { maxSplats: settings.maxSplats }),
  };
  let numbers = createRunNumbers();
  let recording = "recording";
  /** The pieces that are made, all of the walk or its first. */
  let plan: readonly StretchSummary[] = [];
  /** Those that are over. */
  const finished = new Map<number, MadePiece>();
  /** Those that gave no splat, and why. */
  const missing = new Map<number, string>();
  /** Those of an earlier visit that were on their way. */
  const begun = new Map<
    number,
    Pick<FoundPart, "number" | "start" | "splat">
  >();
  /** For the pieces that were not begun. Of a run that came back it is read
   *  again, once one of them has its turn. */
  let walk: (() => Promise<Walk>) | null = null;
  /** The piece that has its turn, and the one the view stands at. */
  let making: number | null = null;
  let standsAt: number | null = null;
  /** What it began with there. */
  let begins: {
    readonly photo: Blob;
    readonly first: RunStart["job"]["photos"][number];
  } | null = null;
  /** What the graphics card allows. */
  let limits: Parameters<typeof jobForCard>[3];
  /** Of a run that came back: what it was begun with. */
  let setupThen: LiveSetup | null = null;
  /** The steps each piece makes. */
  let steps = settings.maxIterations;
  /** The keeper knows of this run. */
  let keeping = false;
  /** The zip made last was one from the pause. */
  let packedPart = false;
  /** It has a splat of each piece of the walk. */
  let packedWalk = false;
  const stop = new AbortController();
  let worker: LiveWorker | null = null;
  /** The worker has a piece to train. */
  let given = false;
  /** The piece at which the run stopped more than once before; 0 for none. */
  let stubborn = 0;
  let view: LiveView | null = null;
  /** The newest splat of the piece in progress. */
  let kept: Blob | null = null;
  /** Of a run of one piece: what it was begun with, whether that lies in the
   *  storage a save empties, its finished splat, and the newest of the longer
   *  run that makes it sharper. */
  let onePiece: RunStart | null = null;
  let photosStored = false;
  let firstSplat: KeptSplat | null = null;
  let longerSplat: KeptSplat | null = null;
  /** The longer run has its turn, or had it. */
  const isLonger = () => store.getState().sharper !== null;
  let openedAt = 0;
  let lost = false;
  const inAr = () => busyAr(store.getState());
  const course = createCourse(deps, (share) =>
    worker?.postMessage({ type: "pace", share }),
  );
  let newest: { ply: Blob; step: number; carry: RunCarry } | null = null;
  let pending: (() => void) | null = null;
  /** Does `action` where the state allows it, and tells the worker and the log. */
  function asked(
    action: ReturnType<
      typeof A.paused | typeof A.continued | typeof A.goodEnough
    >,
    message: ToLive,
    word: string,
  ): void {
    const was = store.getState().phase;
    worked();
    store.dispatch(action);
    const { phase, step } = store.getState();
    if (phase === was) return;
    worker?.postMessage(message);
    log.line(
      `${word} at step ${String(step)}, ${sinceOpened()} after the file`,
    );
  }

  // Time worked, ms: the rests are not in it. The time up to a change belongs
  // to how it was before, so this is asked before each.
  let work = 0;
  let workedTo = 0;
  function worked(): number {
    const { phase, turning } = store.getState();
    const at = now();
    if (phase !== "paused" && !turning) work += at - workedTo;
    workedTo = at;
    return work;
  }
  let left: TimeLeft = NO_TIME;
  /** `least`: minutes that it takes for sure. */
  function readTime(ms: number, done: number, least = 0): void {
    left = nextTimeLeft(left, { ms, done });
    const minutes = left.minutes && Math.max(left.minutes, least);
    if (minutes !== store.getState().minutes)
      store.dispatch(A.minutesLeft(minutes));
  }
  /** While splats are moved the steps get slower, so the longer run takes no
   *  less than its plan's price. */
  const leastMinutes = ({ step, until }: { step: number; until: number }) =>
    isLonger() && step < REUSE.until * until ? minutesOf(longerMs(step)) : 0;
  /** Of the piece in progress. */
  let source: RunSource | null = null;

  /** This device's times; none for photos that are not lined up. */
  let pace = deps.pace?.read() ?? null;
  const paceNow = () => {
    const known = pace ?? GUESS;
    return deps.place === undefined ? { ...known, photoMs: 0 } : known;
  };
  /** Where the times of the piece in progress count from. */
  let from = countFrom(0, 0);
  const several = () => store.getState().goal > 1;
  /** The minutes of the whole walk, from what is done of it. */
  function tellMinutes(): void {
    const s = store.getState();
    if (!several() || deps.switches.besideAr) return;
    const times = paceNow();
    const rest = plan.filter(({ index }) => {
      const n = index + 1;
      return ![s.piece, ...s.finished, ...s.leftOut].includes(n);
    });
    const at = plan[s.piece - 1];
    const ms =
      rest.reduce((sum, p) => sum + pieceMs(p, steps, times), 0) +
      (at === undefined || s.between
        ? 0
        : leftMs(
            {
              ...{ frames: at.frames, prepared: preparedOf(s) },
              ...{ step: s.step, until: s.until },
            },
            steps,
            times,
          ));
    const minutes = minutesOf(ms);
    if (minutes !== s.minutes) store.dispatch(A.minutesLeft(minutes));
  }
  /** Keeps the times the piece that ends now took. */
  function measure(step: number): void {
    const at = plan[store.getState().piece - 1];
    // A page out of sight is slowed down or held, for hours even.
    if (at === undefined || from.unseen) return;
    const was = pace ?? GUESS;
    const next = measured(was, {
      frames: at.frames,
      preparingMs: from.linedUp ? from.preparingMs : null,
      ...{ steps: step - from.step, trainingMs: worked() - from.work },
    });
    if (next === was) return;
    pace = next;
    deps.pace?.write(next);
  }

  const files = createLiveFiles({
    ...deps,
    log: (line) => log.line(line),
  });

  /** What the longer run takes from step `at` on, ms, by the first one's speed.
   *  This device's pace has the renewals in it already. */
  function longerMs(at: number): number {
    if (onePiece === null) return 0;
    const { speed } = firstSplat?.result ?? {};
    const isKnown =
      speed !== undefined && speed.steps >= FEWEST_STEPS && speed.s > 0;
    const [stepMs, renewMs] = isKnown
      ? [speed.s, speed.renewedS ?? 0].map((s) => (1000 * s) / speed.steps)
      : [paceNow().stepMs];
    return sharpenMs(onePiece.job.maxIters, at, stepMs ?? 0, renewMs);
  }
  /** Tells the page in how many minutes the splat can be made sharper. */
  function offerSharper(): void {
    const at = longerSplat ?? firstSplat;
    const ms = at === null || deps.switches.besideAr ? 0 : longerMs(at.step);
    // A run stored by an older page let go of its photos when it was over.
    const has = onePiece !== null && onePiece.photos.length > 1 && ms > 0;
    store.dispatch(A.sharpenOffered(has ? minutesOf(ms) : null));
  }

  /** Puts the one of the two splats in the picture that the store tells of. */
  async function showChosen(): Promise<void> {
    const { sharper: its, piece } = store.getState();
    const splat = its?.shows === "sharper" ? longerSplat : firstSplat;
    if (splat === null || onePiece === null) return;
    const { ply, result } = splat;
    kept = ply;
    finished.set(piece, { source: onePiece.source, ply, result });
    // Without its memory there is no picture to put it into.
    if (lost) return;
    const which: Which = splat === longerSplat ? "sharper" : "first";
    try {
      await view?.show(ply);
      store.dispatch(A.splatSeen({ which, seen: true }));
    } catch (err) {
      log.line(`the splat could not be shown: ${errorText(err)}`);
      store.dispatch(A.splatSeen({ which, seen: false }));
    }
  }

  /** The longer run's splat could not be put in the picture at its end: the
   *  first one is shown, and the other one can still be saved. */
  function turnBack(): void {
    if (!isLonger()) return;
    store.dispatch(A.splatSeen({ which: "sharper", seen: false }));
    if (store.getState().sharper?.shows === "sharper") switchSplat();
  }

  /** The longer run stopped: the first splat takes its place again. */
  function failLonger(say: string, pictureGone: boolean): void {
    if (isOver(store.getState())) {
      // Both are there; without the picture they can still be saved.
      if (pictureGone) endLost(say);
      else log.line(say);
      return;
    }
    log.line(`it was not made sharper: ${say}`);
    endWorker();
    keeper?.flush();
    store.dispatch(A.sharperFailed(say));
    if (pictureGone) endLost(say);
    void showChosen();
    offerSharper();
  }
  function endLost(say: string): void {
    store.dispatch(A.failed(say));
    lost = true;
  }

  /** Ends the run; what the picture shows can still be saved. */
  const fail = (say: string, pictureGone = false): void => {
    if (store.getState().phase === "failed" || stop.signal.aborted) return;
    if (isLonger()) return failLonger(say, pictureGone);
    log.line(`the run stopped: ${say}`, inAr());
    // The card's memory goes back at once; the picture stays.
    endWorker();
    store.dispatch(A.failed(say));
    keeper?.flush();
    lost = pictureGone;
    // Nothing is drawn behind the camera: `startAr` shows the newest after.
    if (inAr()) course.stop();
  };
  const sinceOpened = (): string => seconds(now() - openedAt);

  /** The piece in progress stopped. The only one ends the run, and so does one
   *  that fails behind the camera; else the others go on, and what this one had
   *  to show is kept as it is. */
  function failPiece(say: string): void {
    if (!several() || inAr()) return fail(say);
    const { piece: number, phase, kept: shown } = store.getState();
    // It had its end already.
    if (finished.has(number) || missing.has(number)) return;
    if (isOver(store.getState())) return;
    if (stop.signal.aborted || phase === "asking") return;
    if (shown !== null && kept !== null && source !== null) {
      log.line(
        `splat ${String(number)} ends at step ${String(shown.step)}: ${say}`,
      );
      endWorker();
      finished.set(number, { source, ply: kept, result: null });
      store.dispatch(A.leftOut(say));
      keeper?.enough();
      void makeNext();
      return;
    }
    log.line(`splat ${String(number)} is left out: ${say}`);
    endWorker();
    kept = null;
    missing.set(number, say);
    store.dispatch(A.leftOut(say));
    if (keeping) keeper?.leaveOut({ number, why: say });
    void makeNext();
  }
  function endWorker(): void {
    worker?.terminate();
    worker = null;
    given = false;
  }
  /** What is not the piece's fault would meet every one after it too: no net
   *  for the trainer's script, a card that is gone. The run stops then, and all
   *  that is stored waits for a reload. A piece with a splat ends with it, and
   *  one that kept stopping the run is left out. */
  function failAround(say: string): void {
    const { piece, kept: shown } = store.getState();
    if (shown !== null || piece === stubborn) failPiece(say);
    else fail(say);
  }
  /** The worker stopped. Before it had a piece of several, none is at fault:
   *  the next one to train gets a new worker. */
  function workerFailed(say: string, around: boolean): void {
    if (!several() || given) return around ? failAround(say) : failPiece(say);
    log.line(`the trainer stopped before its turn: ${say}`);
    endWorker();
  }

  /** Puts a splat of `piece` in the picture and says how long that took. */
  async function show(
    { ply, step, carry }: NonNullable<typeof newest>,
    piece = store.getState().piece,
  ): Promise<void> {
    const shownFrom = now();
    const { shows } = store.getState();
    const longer = isLonger();
    const its = numbers;
    await view?.show(ply);
    if (stop.signal.aborted) return;
    its.renewed(step, now() - shownFrom);
    // The next piece has its turn by now.
    if (store.getState().piece !== piece) return;
    // Which of the two splats is there is settled once the longer run is over.
    if (longer && isOver(store.getState())) return;
    if (step > (store.getState().kept?.step ?? 0)) {
      kept = ply;
      const splat = { ply, step, carry, over: null, result: null };
      if (longer) longerSplat = splat;
      keeper?.splat(splat);
    }
    if (shows !== "splat")
      log.line(`first splat in the picture ${sinceOpened()} after the file`);
    store.dispatch(A.splatShown(step));
  }

  function hear(message: FromLive): void {
    switch (message.type) {
      case "stage":
        store.dispatch(A.stageReached(message));
        tellMinutes();
        return;
      case "step":
        if (store.getState().phase === "preparing") {
          log.line(`first steps done ${sinceOpened()} after the file`);
          left = NO_TIME;
          workedTo = now();
          from.preparingMs = now() - from.at;
          ({ step: from.step } = message);
          from.work = work;
        }
        if (inAr()) course.steps(message.step - store.getState().step);
        store.dispatch(A.stepped(message));
        // The AR measurement's run has no end to count down to.
        if (several()) tellMinutes();
        else if (
          store.getState().phase === "training" &&
          !deps.switches.besideAr
        )
          readTime(
            worked(),
            message.step / message.until,
            leastMinutes(message),
          );
        return;
      case "splat": {
        if (inAr()) {
          newest = message;
          worker?.postMessage({ type: "shown" });
          return;
        }
        const acknowledge = () => {
          if (pending !== acknowledge) return;
          pending = null;
          worker?.postMessage({ type: "shown" });
        };
        pending = acknowledge;
        const { piece } = store.getState();
        show(message).then(acknowledge, (err: unknown) => {
          // Of a piece that is over by now it costs nothing.
          if (store.getState().piece === piece)
            failPiece(`The splat could not be shown (${errorText(err)}).`);
        });
        return;
      }
      case "ended": {
        const { result, ply, carry } = message;
        const { piece, enough } = store.getState();
        if (source === null || finished.has(piece)) return;
        // A step of the longer run costs more, and is no measure of the next.
        if (!isLonger()) measure(result.step);
        store.dispatch(A.ended(result));
        kept = ply;
        finished.set(piece, { source, ply, result });
        const over = enough ? "enough" : "itself";
        const { step } = result;
        const splat = { ply, step, carry, over, result } as const;
        keeper?.splat(splat, "now");
        if (isLonger()) longerSplat = splat;
        else if (onePiece !== null) firstSplat = splat;
        offerSharper();
        // It is over for good, so the card's memory goes back.
        endWorker();
        tellMinutes();
        const its = numbers;
        // A longer run that did not pay leaves the first splat in the picture.
        const stays = store.getState().sharper?.shows === "first";
        within(
          stays ? showChosen() : show({ ply, step, carry }, piece),
          SHOW_MS,
        )
          .catch((err: unknown) => {
            log.line(`the splat could not be shown: ${errorText(err)}`);
            turnBack();
          })
          .finally(() => {
            log.line(its.line(result));
            if (firstSplat !== null && longerSplat !== null)
              log.line(bothScores(firstSplat, longerSplat));
            // Only now, so that nobody is moved on under their finger.
            void makeNext();
          });
        return;
      }
      case "failed":
        workerFailed(message.say, message.card === true);
        return;
      case "note":
        log.line(message.text);
    }
  }

  function theWorker(): LiveWorker {
    if (worker === null) {
      const mine = (worker = deps.spawn());
      // One that was let go must not speak for the one after it.
      mine.onmessage = ({ data }) => {
        if (worker === mine) hear(data);
      };
      mine.onerror = ({ message }) => {
        if (worker === mine)
          workerFailed(
            `The trainer stopped unexpectedly (${message ?? "no reason"}).`,
            true,
          );
      };
    }
    return worker;
  }
  function warm(): void {
    if (!deps.switches.early) return;
    // Not before the device is known to be able to: its words come first.
    void deps.probe().then((found) => {
      if (stop.signal.aborted || store.getState().phase === "failed") return;
      if (found.kind === "ready" || found.kind === "integrated") {
        theWorker().postMessage({ type: "warm", setup });
      }
    });
  }
  // A run that came back starts nothing on the card by itself: that may be
  // what the page died of.
  if (keeper === undefined) warm();
  else
    void comeBack(keeper).then((there) => {
      if (!there) warm();
    });

  function newView(): LiveView {
    return deps.makeView({
      onMoving: (moving) => {
        if (inAr()) return;
        worked();
        store.dispatch(A.turned(moving));
        worker?.postMessage({ type: "moving", moving });
      },
      onGap: (ms) => numbers.gap(ms),
    });
  }

  /** Puts the run of an earlier visit into the picture; false without one. */
  async function comeBack(its: RunKeeper): Promise<boolean> {
    store.dispatch(A.earlierRun("looking"));
    const found = await its.look(() => store.dispatch(A.earlierRun("opening")));
    const atStart = () =>
      !stop.signal.aborted && store.getState().phase === "start";
    if (!atStart()) return false;
    switch (found.kind) {
      case "found":
        break;
      case "held":
      case "newer":
      case "unreadable":
      case "damaged":
        store.dispatch(A.earlierRun(found.kind));
        return false;
      default:
        store.dispatch(A.earlierRun("none"));
        return false;
    }
    store.dispatch(A.earlierRun("opening"));
    const { parts, stopped } = found.run;
    // The one that was on its way, else the last that was finished.
    const part = parts.find((p) => p.splat.over === null) ?? parts.at(-1);
    if (part === undefined) return false;
    const { start, splat } = part;
    const { sharper: longer, unread } = part;
    // Told once the run's own log is there again, which takes the log's place.
    const said = unread
      ? ["the sharper splat of an earlier visit could not be read"]
      : [];
    const shows = (one: FoundPart["splat"]): Promise<boolean> =>
      showReturned(start, one).then(
        () => true,
        (err: unknown) => {
          view?.dispose();
          view = null;
          said.push(
            `the splat of step ${String(one.step)} of an earlier visit could not be shown: ${errorText(err)}`,
          );
          return false;
        },
      );
    // Each of the two is there also where the other one cannot be shown.
    const best = longer === null ? "first" : showsAtReturn(splat, longer);
    let which: Which | null = null;
    let unseen = unread;
    let unshown = false;
    for (const one of [best, otherOf(best)]) {
      const there = one === "first" ? splat : longer;
      if (which !== null || there === null) continue;
      if (await shows(there)) which = one;
      else if (one === "sharper") unseen = true;
      else unshown = true;
    }
    if (which === null) {
      for (const line of said) log.line(line);
      store.dispatch(A.earlierRun("not-shown"));
      return false;
    }
    if (!atStart()) return false;
    takeBack(found.run);
    ({ source, name: recording } = start);
    const shown = which === "sharper" && longer !== null ? longer : splat;
    kept = shown.ply;
    if (plan.length === 1) {
      ({ onePiece, photosStored } = { onePiece: start, photosStored: true });
      longerSplat = longer;
      if (splat.over !== null) firstSplat = splat;
      if (longer !== null) {
        const { ply, result } = shown;
        if (longer.over === null && which === "sharper")
          finished.delete(part.number);
        else finished.set(part.number, { source: start.source, ply, result });
      }
    }
    standsAt = part.number;
    showLines();
    log.resume(found.run.log);
    for (const line of said) log.line(line);
    const waits = stopped > 0;
    const both = longer === null ? [splat] : [splat, longer];
    const inFile = both.filter((one) => one.saved === true).length;
    const how =
      inFile === 0
        ? "over and not saved"
        : inFile === both.length
          ? "over and saved"
          : "over, and one of two splats saved";
    log.line(
      `came back at step ${String(shown.step)}, ${new Date().toISOString()}, ${waits ? `stopped ${String(stopped)} in a row` : how}; the times count from here`,
    );
    const until = start.job.maxIters;
    store.dispatch(
      A.cameBack({
        ...{ ...toldOf(splat), until, stopped, pieces: start.pieces },
        ...{ scan: start.scan, unread: unseen, unshown },
        ...{ goal: plan.length, piece: part.number },
        ...{ finished: [...finished.keys()], leftOut: [...missing.keys()] },
        ...(longer === null
          ? {}
          : {
              sharper: {
                ...{ ...toldOf(longer), until: longerPlan(until) },
                shows: which,
              },
            }),
      }),
    );
    if (firstSplat !== null) offerSharper();
    if (plan.length > 1)
      log.line(
        `of ${String(plan.length)} splats finished: ${[...finished.keys()].join(", ") || "none"}`,
      );
    return true;
  }

  /** Takes over what is stored of a run: the pieces that are over, those that
   *  were on their way, and the recording for the others. */
  function takeBack(run: FoundRun): void {
    const [first] = run.parts;
    if (first === undefined) return;
    keeping = true;
    plan = first.start.plan ?? [first.start.source.stretch];
    setupThen = setupOf(first.start);
    steps = first.start.job.maxIters;
    for (const p of run.parts) {
      const { source: its } = p.start;
      const { ply, result, over } = p.splat;
      if (over === null) begun.set(p.number, p);
      else finished.set(p.number, { source: its, ply, result });
    }
    for (const { number, why } of run.leftOut) missing.set(number, why);
    const { recording: file } = run;
    if (file !== null) {
      let read: Promise<Walk> | null = null;
      walk = () => (read ??= readAgain(file, first.start));
      return;
    }
    for (const { index } of plan) {
      const n = index + 1;
      if (!finished.has(n) && !begun.has(n) && !missing.has(n))
        missing.set(n, "the recording was not stored when the page stopped");
    }
  }

  /** The recording of a run that came back, planned as it was then. Rejects
   *  where it is not the same any more. */
  async function readAgain(file: Blob, start: RunStart): Promise<Walk> {
    const read = await deps
      .read(file, () => {})
      .catch((err: unknown) => {
        throw new UnreadError(errorText(err));
      });
    // It was read before it was stored, and the reader tells a disk that does
    // not answer as a refused file.
    if (read.kind === "refused") throw new UnreadError(read.reason);
    const { inputs } = read;
    const pieces = deps.plan(inputs);
    const said = (all: readonly StretchSummary[]): string =>
      JSON.stringify(all.map(summaryOf));
    if (said(pieces) !== said(plan))
      throw new Error("the walk would be cut in another way now");
    const { maxIters } = start.job;
    const { maxSplats } = start.setup;
    return {
      ...{ file, inputs, pieces },
      settings: {
        ...settings,
        ...{ minIterations: maxIters, maxIterations: maxIters },
        ...(maxSplats === undefined ? {} : { maxSplats }),
      },
    };
  }

  const toldOf = ({ step, over, result, saved = false }: KeptSplat) => ({
    ...{ step, over, result, saved },
  });

  async function showReturned(
    start: RunStart,
    splat: FoundPart["splat"],
  ): Promise<void> {
    openedAt = now();
    const [photo] = start.photos;
    const [first] = start.job.photos;
    if (photo === undefined || first === undefined) throw new Error("no photo");
    view = newView();
    begins = { photo, first };
    // The first photo stands where the view begins, until the splat is there.
    view.begin(await deps.decode(photo), first.pose, first.camera);
    if ((await within(view.show(splat.ply), SHOW_MS)) === "late")
      throw new Error("it took too long");
  }

  /** Trains `start`, from its beginning or from the splat it had. */
  function train(start: RunStart, splat?: FoundPart["splat"]): void {
    const { bend, photos } = start;
    const longer = isLonger();
    const maxIters = longerPlan(start.job.maxIters);
    const job = longer ? { ...start.job, maxIters } : start.job;
    theWorker().postMessage({
      ...{ type: "open", setup: start.setup, job, photos },
      ...(longer ? { reuse: true } : {}),
      ...(bend === undefined ? {} : { bend }),
      ...(splat === undefined
        ? {}
        : { resume: { ...splat.carry, step: splat.step, ply: splat.ply } }),
    });
    given = true;
    if (store.getState().turning)
      theWorker().postMessage({ type: "moving", moving: true });
  }

  /** The setup of a run that came back: whether AR is measured is this visit's
   *  address's to say, the rest is as it was. */
  function setupOf({ setup: was }: RunStart): LiveSetup {
    const { besideAr: _, ...switches } = was.switches;
    const { besideAr } = deps.switches;
    return {
      ...was,
      switches: { ...switches, ...(besideAr ? { besideAr } : {}) },
    };
  }

  async function resume(): Promise<void> {
    store.dispatch(A.wentOn());
    const { stopped, piece } = store.getState();
    if (stopped > 1) stubborn = piece;
    if (longerSplat !== null) goOnLonger(longerSplat);
    await goOnReturned();
  }

  /** The longer run has its turn from `splat` on. */
  function goOnLonger(splat: KeptSplat): void {
    const { phase, piece: number, sharper } = store.getState();
    if (phase !== "preparing" || onePiece === null || firstSplat === null)
      return;
    // In memory, and stored anew where a save had emptied the storage.
    const saved = sharper?.other.save === "saved";
    keeper?.sharpen(onePiece, { ...firstSplat, saved });
    begun.set(number, { number, start: onePiece, splat });
    finished.delete(number);
    making = null;
  }

  async function sharpen(): Promise<void> {
    if (
      !canSharpen(store.getState()) ||
      onePiece === null ||
      firstSplat === null
    )
      return;
    const until = longerPlan(onePiece.job.maxIters);
    const shown = kept;
    store.dispatch(A.sharpened({ until }));
    // The next moving of splats counts from where the longer run begins.
    const { step, carry } = firstSplat;
    const begin = longerSplat ?? {
      ...firstSplat,
      carry: { ...carry, lastRefine: step },
    };
    log.line(
      `making it sharper, from step ${String(begin.step)} to ${String(until)}`,
    );
    goOnLonger(begin);
    // It goes on from the one that is not in the picture.
    if (begin.ply !== shown) {
      kept = begin.ply;
      view?.show(begin.ply).catch((err: unknown) => {
        log.line(`the splat could not be shown: ${errorText(err)}`);
      });
    }
    await goOnReturned();
  }
  function switchSplat(): void {
    if (!canSwitch(store.getState())) return;
    store.dispatch(A.switched());
    void showChosen();
  }
  async function goOnReturned(): Promise<void> {
    if (store.getState().phase !== "preparing") return;
    // Noted before the card is touched, for the case that this ends the page.
    await keeper?.goOn();
    const found = await deps.probe();
    if (stop.signal.aborted || store.getState().phase !== "preparing") return;
    if (found.kind === "no-webgpu" || found.kind === "no-adapter")
      return fail("This browser cannot train right now.");
    await makeNext();
  }

  /** The piece that has its turn, once: from where it was, or from its
   *  beginning. */
  async function makeNext(): Promise<void> {
    const { phase, piece, goal } = store.getState();
    if (phase !== "preparing" || making === piece) return;
    if (stop.signal.aborted) return;
    making = piece;
    numbers = createRunNumbers();
    left = NO_TIME;
    from = countFrom(now(), work);
    tellMinutes();
    if (goal > 1) log.line(`splat ${String(piece)} of ${String(goal)}`);
    const isPast = (): boolean =>
      stop.signal.aborted ||
      making !== piece ||
      store.getState().phase !== "preparing";
    try {
      const found = begun.get(piece);
      if (found !== undefined) await takeUp(found, isPast);
      else if (walk !== null) await makePiece(await walk(), piece, isPast);
      else throw new Error("the recording is not there");
    } catch (err) {
      if (isPast()) return;
      if (err instanceof UnreadError)
        return fail(`The recording could not be read (${err.message}).`);
      failPiece(
        goal > 1
          ? errorText(err)
          : `The recording could not be opened (${errorText(err)}).`,
      );
    }
  }

  async function takeUp(
    { number, start, splat }: Pick<FoundPart, "number" | "start" | "splat">,
    isPast: () => boolean,
  ): Promise<void> {
    if (standsAt !== number) {
      await stand(number, start.job, () => Promise.resolve(start.photos[0]));
      if (isPast()) return;
      await within(view?.show(splat.ply) ?? Promise.resolve(), SHOW_MS).catch(
        (err: unknown) =>
          log.line(`the splat could not be shown: ${errorText(err)}`),
      );
      if (isPast()) return;
      // Also where it is not in the picture: it is what the piece ends with
      // when its trainer fails before the next one.
      kept = splat.ply;
      store.dispatch(A.splatShown(splat.step));
    }
    log.line(`going on from step ${String(splat.step)}`);
    ({ source } = start);
    showLines();
    keeper?.next(start);
    train({ ...start, setup: setupOf(start) }, splat);
  }

  /** Gives the view the lines measured in the piece it stands at, once they are
   *  worked out. */
  function showLines(): void {
    if (source === null || source.stretch.index + 1 !== standsAt) return;
    view?.measure(source.measurements ?? []);
  }

  /** Puts the view where the piece begins, at its first photo. */
  async function stand(
    number: number,
    job: RunStart["job"],
    photoOf: (entry: string) => Promise<Blob | undefined>,
  ): Promise<void> {
    const [first] = job.photos;
    if (first === undefined) throw new Error("the piece has no photos");
    view ??= newView();
    const blob = await photoOf(first.entry);
    if (blob === undefined) throw new Error("no photo");
    const photo = await deps.decode(blob);
    if (stop.signal.aborted) return photo.close();
    // The picture may have been taken meanwhile.
    if (view === null) photo.close();
    else view.begin(photo, first.pose, first.camera);
    begins = { photo: blob, first };
    standsAt = number;
    store.dispatch(A.photoShown());
  }

  async function comeForward(): Promise<void> {
    const at = begins;
    const { phase, piece } = store.getState();
    if (view !== null || at === null || stop.signal.aborted) return;
    if (phase === "preparing" && standsAt !== piece) return;
    try {
      const mine = (view = newView());
      lost = false;
      const photo = await deps.decode(at.photo);
      const isPast = (): boolean => view !== mine || begins !== at;
      if (isPast()) return photo.close();
      mine.begin(photo, at.first.pose, at.first.camera);
      showLines();
      // One that comes meanwhile was shown before the view began.
      for (let shown: Blob | null = null; kept !== null && kept !== shown;) {
        shown = kept;
        await within(mine.show(shown), SHOW_MS);
        if (isPast()) return;
      }
    } catch (err) {
      log.line(`the picture could not be shown again: ${errorText(err)}`);
    }
  }

  /** Lets go of a run that came back: another recording takes its place. */
  function clear(): void {
    view?.dispose();
    view = null;
    kept = source = walk = making = standsAt = begins = null;
    onePiece = firstSplat = longerSplat = null;
    keeping = lost = photosStored = false;
    stubborn = 0;
    setupThen = null;
    steps = settings.maxIterations;
    plan = [];
    for (const known of [finished, missing, begun]) known.clear();
  }

  /** The job on corrected positions where that was asked for and works. */
  async function placed(ask: Parameters<PlacePiece>[0]) {
    const plain = {
      message: { job: ask.job, photos: ask.photos },
      positions: "recorded" as const,
      file: null,
    };
    if (deps.place === undefined) return plain;
    const made = await deps.place(ask, {
      signal: stop.signal,
      onFraction: (done) => {
        from.linedUp = true;
        store.dispatch(A.stageReached({ stage: "lining-up", done }));
        if (several()) return tellMinutes();
        // A finger does not hold this work: all of its time counts.
        readTime(now(), done);
      },
      say: (line) => log.line(line),
    });
    if (made.kind === "recorded") return plain;
    const { job, bend, file } = made;
    const byName = new Map(
      ask.job.photos.map((p, i) => [p.name, ask.photos[i]]),
    );
    const photos = job.photos.map((p) => byName.get(p.name) ?? new Blob());
    return {
      message: { job, bend, photos },
      ...{ positions: "corrected" as const, file },
    };
  }

  async function open(
    chosen: Blob & { readonly name?: string },
    scan?: string,
  ): Promise<void> {
    const was = store.getState().phase;
    store.dispatch(A.opening({ scan }));
    if (store.getState().phase !== "reading") return;
    if (was !== "start") clear();
    recording = chosen.name ?? recording;
    openedAt = now();
    log.begin();
    log.line(`recording of ${(chosen.size / 1e6).toFixed(0)} MB`);
    const file = await deps.takeIn(chosen);
    if (stop.signal.aborted) return;
    log.line(
      file === chosen
        ? "read where it lies"
        : `taken into memory in ${sinceOpened()}`,
    );
    const read = await deps.read(file, (done, total) =>
      store.dispatch(A.readOn(total > 0 ? done / total : 0)),
    );
    if (stop.signal.aborted) return;
    if (read.kind === "refused") {
      log.line("recording refused");
      store.dispatch(A.refused(recordingRefusal(read.reason, read.code)));
      return;
    }
    const { inputs } = read;
    const pieces = deps.plan(inputs);
    const refuse = (reason: string): void => {
      log.line(`recording refused: ${reason}`);
      store.dispatch(A.refused(recordingRefusal(reason)));
    };
    const [first] = pieces;
    if (first === undefined) {
      return refuse("The recording has too few photos to train on.");
    }
    await deps.probe().then((found) => {
      limits = "limits" in found ? found.limits : undefined;
    });
    let at = 0;
    const cardOf = (p: PlannedWindow) =>
      jobForCard(inputs, p, settings, limits);
    let card = cardOf(first);
    // One piece too large for the card is no reason to refuse the others.
    for (const p of pieces.slice(1)) {
      if (card.kind === "fits") break;
      ({ index: at } = p);
      card = cardOf(p);
    }
    if (card.kind === "too-small") return refuse(card.detail);
    const { job } = card;
    log.line(
      `${String(inputs.census.frames)} photos over ${inputs.census.pathM.toFixed(0)} m in ${String(pieces.length)} pieces, ${at === 0 ? "the first one" : `piece ${String(at + 1)}`} trains on ${String(job.photos.filter((p) => p.train).length)} and is scored on ${String(job.evalFrames.length)}; read in ${sinceOpened()}`,
    );
    walk = () => Promise.resolve({ file, inputs, pieces, settings });
    plan = pieces.map(summaryOf);
    store.dispatch(A.opened({ pieces: pieces.length }));
    try {
      // Alone and before the others, so that it is there at once.
      await stand(at + 1, job, async (entry) => {
        const [blob] = await deps.readPhotos(file, [entry]);
        return blob;
      });
    } catch (err) {
      return fail(`The recording could not be opened (${errorText(err)}).`);
    }
    if (stop.signal.aborted) return;
    log.line(`first picture ${sinceOpened()} after the file`);
    if (pieces.length === 1) return makeNext();
    const [one = 0, ...others] = plan.map((p) => pieceMs(p, steps, paceNow()));
    store.dispatch(
      A.asked({
        minutes: minutesOf(others.reduce((sum, ms) => sum + ms, one)),
        ...{ first: minutesOf(one), measured: pace !== null },
      }),
    );
  }

  function choose(which: "all" | "first"): void {
    const { phase } = store.getState();
    store.dispatch(A.chosen(which));
    if (phase !== "asking") return;
    if (which === "first") plan = plan.slice(0, 1);
    log.line(which === "first" ? "only the first splat" : "all splats");
    void makeNext();
  }

  /** One piece from its photos on, handed to the worker. Throws where it cannot
   *  be made. */
  async function makePiece(
    { file, inputs, pieces, settings: its }: Walk,
    number: number,
    isPast: () => boolean,
  ): Promise<void> {
    const planned = pieces[number - 1];
    if (isPast()) return;
    if (planned === undefined) throw new Error("the walk has no such piece");
    if (limits === undefined) {
      const found = await deps.probe();
      limits = "limits" in found ? found.limits : undefined;
    }
    const card = jobForCard(inputs, planned, its, limits);
    if (card.kind === "too-small") throw new Error(card.detail);
    const { job } = card;
    if (standsAt !== number)
      await stand(number, job, async (entry) => {
        const [blob] = await deps.readPhotos(file, [entry]);
        return blob;
      });
    const photosFrom = now();
    const photos = await deps.readPhotos(
      file,
      job.photos.map((p) => p.entry),
    );
    log.line(`photos read in ${seconds(now() - photosFrom)}`);
    const {
      message,
      positions,
      file: positionsFile,
    } = await placed({ ...{ recording: file, inputs, planned, job, photos } });
    // A run that failed meanwhile must not start a new worker.
    if (isPast()) return;
    const poses = posesFile({
      ...{ photos: message.job.photos, folder: inputs.folder, positions },
      ...("bend" in message ? { bend: message.bend } : {}),
    });
    const measurements = pieceMeasurements({
      actions: inputs.measuredActions,
      captures: inputs.captures,
      windows: pieces.map(({ window }) => window),
      index: planned.index,
      recorded: job.photos,
      trained: positions === "corrected" ? message.job.photos : null,
    });
    const { frames, pathM, frameWidth, frameHeight } = inputs.census;
    source = {
      census: { frames, pathM, frameWidth, frameHeight },
      line: deps.line(inputs.captures),
      stretch: summaryOf(planned),
      ...{ positions, file: positionsFile, poses },
      ...(measurements.length > 0 ? { measurements } : {}),
    };
    showLines();
    const { scan } = store.getState();
    const start: RunStart = {
      ...{ name: recording, ...message, source, plan, pieces: pieces.length },
      ...(scan === null ? {} : { scan }),
      setup: setupThen ?? setup,
    };
    if (plan.length === 1) onePiece = start;
    train(start);
    keep(start, file);
  }

  /** Has the piece stored from now on. */
  function keep(start: RunStart, file: Blob): void {
    if (keeping) return keeper?.next(start);
    keeping = true;
    if (plan.length > 1) keeper?.begin(start, file);
    else keeper?.begin(start);
    // Pieces before it can have been left out already.
    for (const [number, why] of missing) keeper?.leaveOut({ number, why });
  }

  /** Every piece as it can be saved now. */
  function savable(): (MadePiece | LackingPiece)[] {
    const s = store.getState();
    return plan.map((stretch) => {
      const n = stretch.index + 1;
      const made = finished.get(n);
      if (made !== undefined) return made;
      // What the picture shows of a run that stopped can still be saved.
      if (isOver(s) && n === s.piece && s.kept && kept && source)
        return { source, ply: kept, result: s.kept.result };
      return { stretch, why: missing.get(n) ?? "it was not trained yet" };
    });
  }
  const isMade = (p: MadePiece | LackingPiece): p is MadePiece => "source" in p;

  return {
    open,
    name: () => recording,
    choose,
    resume,
    async lookAgain() {
      const { phase, earlier, sorting } = store.getState();
      if (keeper === undefined || phase !== "start") return;
      if ((earlier === "held" || earlier === "none") && !sorting)
        await comeBack(keeper);
    },
    pause() {
      asked(A.paused(), { type: "pause", paused: true }, "paused");
      if (store.getState().phase === "paused") keeper?.flush();
    },
    goOn() {
      asked(A.continued(), { type: "pause", paused: false }, "continued");
      // It was held between two pieces.
      void makeNext();
    },
    goodEnough() {
      const { phase, piece } = store.getState();
      asked(A.goodEnough(), { type: "finish" }, "good enough");
      if (phase !== "returned" || store.getState().phase === "returned") return;
      keeper?.enough();
      if (longerSplat !== null) {
        longerSplat = { ...longerSplat, over: "enough" };
        void showChosen();
        return offerSharper();
      }
      if (source !== null && kept !== null)
        finished.set(piece, { source, ply: kept, result: null });
      const was = begun.get(piece);
      if (onePiece !== null && was !== undefined) {
        firstSplat = { ...was.splat, over: "enough" };
        offerSharper();
      }
      void goOnReturned();
    },
    sharpen,
    switchSplat,
    hidden() {
      from.unseen = true;
      keeper?.flush();
    },
    saved() {
      // What is stored is still needed for the pieces that are to come.
      if (packedPart) return;
      const s = store.getState();
      // Only the store knows what is in a file. One of the two is none of the
      // other.
      if (unsaved({ ...s, save: "saved" }).length > 0)
        return keeper?.savedOne(s.sharper?.shows ?? "first");
      // The photos go with what is stored.
      if (photosStored && onePiece !== null)
        onePiece = { ...onePiece, photos: onePiece.photos.slice(0, 1) };
      offerSharper();
      // The rest of the walk can be made only from the scan.
      const done = packedWalk ? s.scan : null;
      void keeper?.saved(async () => {
        if (done !== null) await deps.scanDone?.(done);
      });
    },
    async startAr(request) {
      if (!deps.switches.besideAr || inAr()) return;
      store.dispatch(A.arRequested());
      if (!inAr()) return;
      worker?.postMessage({ type: "pace", share: 0 });
      worker?.postMessage({ type: "moving", moving: false });
      store.dispatch(A.turned(false));
      pending?.();
      await course.run(request);
      if (stop.signal.aborted || lost) return;
      view?.repaint();
      const latest = newest;
      newest = null;
      if (latest)
        await show(latest).catch((err: unknown) =>
          failPiece(`The splat could not be shown (${errorText(err)}).`),
        );
    },
    pack() {
      const s = store.getState();
      const all = savable();
      if (!canSave(s) || !all.some(isMade)) return null;
      packedPart = !isOver(s) || (s.goal > 1 && nextPiece(s) !== null);
      packedWalk = all.filter(isMade).length >= s.pieces;
      return files.pack(all, () => log.text());
    },
    files() {
      const made = savable().filter(isMade);
      return isOver(store.getState()) && made.length > 0
        ? files.forEditors(made)
        : null;
    },
    stepAside() {
      const was = view;
      view = null;
      was?.dispose();
    },
    comeForward,
    walk: () => (canSave(store.getState()) ? files.open(savable()) : null),
    pictureLost: () => fail("The device took the picture's memory back.", true),
    dispose() {
      stop.abort();
      course.stop();
      worker?.terminate();
      view?.dispose();
    },
  };
}
