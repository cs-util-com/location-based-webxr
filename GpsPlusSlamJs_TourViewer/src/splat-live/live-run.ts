/**
 * One run of the live page, from the chosen file to its end: reads the
 * recording, takes the first piece of its walk, hands it to the trainer's
 * worker and passes on what comes back to the store, the view and the log. It
 * holds the splat that can be saved and, during AR, the latest one awaiting
 * display.
 *
 * @see live-run.ts.md
 */

import { jobForCard } from "../splat-trainer/gpu-trainer.js";
import type { PlacePiece } from "../splat-trainer/piece-positions.js";
import type {
  ReadProgress,
  SplatInputs,
  SplatInputsRead,
} from "../splat-trainer/recording-reader.js";
import type { GpuProbe } from "../splat-trainer/trainer-adapter.js";
import type { TrainerSettings } from "../splat-trainer/trainer-defaults.js";
import { summaryOf, type WindowPlanner } from "../splat-trainer/window-plan.js";
import type { WalkedLine } from "../splat-view/splat-package-format.js";
import { createCourse, type RequestAr } from "./ar-course.js";
import { createRunNumbers } from "./live-log.js";
import type { FoundPart } from "./kept-run.js";
import type { RunSource, RunStart } from "./kept-run-format.js";
import { livePackage } from "./live-package.js";
import { posesFile } from "./poses-file.js";
import { recordingRefusal } from "./live-refusals.js";
import { busyAr, liveActions as A, type LiveState } from "./live-slice.js";
import type { LiveSwitches } from "./live-switches.js";
import type { FromLive, LiveSetup, RunCarry, ToLive } from "./live-trainer.js";
import type { LiveView } from "./live-view.js";
import type { RunKeeper } from "./run-keeper.js";
import { within } from "../splat-viewer/time-limit.js";
import { nextTimeLeft, NO_TIME, type TimeLeft } from "./time-left.js";

/** The parts of the Worker the run uses. */
export interface LiveWorker {
  postMessage(message: ToLive): void;
  terminate(): void;
  onmessage: ((event: { readonly data: FromLive }) => void) | null;
  onerror: ((event: { readonly message?: string }) => void) | null;
}

export interface LiveRunDeps {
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
  /** The splat as an SPZ; rejects where none can be made. */
  readonly toSpz: (ply: Blob) => Promise<Blob>;
  /** The splat as editors expect it; rejects for what is no splat. */
  readonly forEditor: (ply: Blob) => Promise<Blob>;
  readonly now: () => number;
}

/** A splat alone, as files. */
export interface SplatFiles {
  readonly ply: Blob;
  /** Null where none could be made; the log says why. */
  readonly spz: Blob | null;
}

export interface LiveRun {
  open(file: Blob & { readonly name?: string }): Promise<void>;
  /** The recording's file name, also of a run that came back. */
  name(): string;
  /** Goes on with the run that came back. */
  resume(): Promise<void>;
  /** Holds the training until `goOn`. */
  pause(): void;
  goOn(): void;
  /** A few steps more, then the end; only while it is paused. A run that came
   *  back ends as it is. */
  goodEnough(): void;
  /** The page is out of sight, and may be dropped there. */
  hidden(): void;
  /** What `pack` gave is in the person's hands. */
  saved(): void;
  startAr(request: RequestAr): Promise<void>;
  /** The package of the splat that can be saved, or null without one. It
   *  holds the PLY where no SPZ could be made. */
  pack(): Promise<Blob> | null;
  /** The splat that can be saved as files for an editor, or null without one. */
  files(): Promise<SplatFiles> | null;
  /** The view's memory was taken back: the training ends too. */
  pictureLost(): void;
  dispose(): void;
}

const errorText = (err: unknown): string =>
  err instanceof Error ? err.message : String(err);
const megabytes = (file: Blob): string => `${(file.size / 1e6).toFixed(1)} MB`;
const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;
/** Longer than a slow phone takes to show a splat, ms of seen time. One that
 *  never comes must not keep the start page for good. */
const SHOW_MS = 30_000;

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
  /** The run of an earlier visit, while it is in the picture as it came. */
  let returned: RunStart | null = null;
  /** What going on needs beside the splat that is kept. */
  let carried: RunCarry | null = null;
  const stop = new AbortController();
  let worker: LiveWorker | null = null;
  let view: LiveView | null = null;
  let kept: Blob | null = null;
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
  function readTime(ms: number, done: number): void {
    left = nextTimeLeft(left, { ms, done });
    if (left.minutes !== store.getState().minutes)
      store.dispatch(A.minutesLeft(left.minutes));
  }
  let source: RunSource | null = null;

  /** The SPZs made, for a second save or export of the same splat. */
  const small = new WeakMap<Blob, Blob>();
  async function filesOf(ply: Blob): Promise<SplatFiles> {
    const made = small.get(ply);
    if (made !== undefined) return { ply, spz: made };
    const from = now();
    try {
      const spz = await deps.toSpz(ply);
      small.set(ply, spz);
      log.line(
        `SPZ of ${megabytes(spz)} made of a PLY of ${megabytes(ply)} in ${seconds(now() - from)}`,
      );
      return { ply, spz };
    } catch (err) {
      log.line(`no SPZ, the PLY is used: ${errorText(err)}`);
      return { ply, spz: null };
    }
  }

  /** The splat turned for editors last, kept for a second export. */
  let turned: { readonly of: Blob; readonly ply: Blob } | null = null;
  async function editorFiles(ply: Blob): Promise<SplatFiles> {
    if (turned?.of !== ply)
      turned = { of: ply, ply: await deps.forEditor(ply) };
    return filesOf(turned.ply);
  }

  /** Ends the run; what the picture shows can still be saved. */
  const fail = (say: string, pictureGone = false): void => {
    if (store.getState().phase === "failed" || stop.signal.aborted) return;
    log.line(`the run stopped: ${say}`, inAr());
    // The card's memory goes back at once; the picture stays.
    worker?.terminate();
    worker = null;
    store.dispatch(A.failed(say));
    keeper?.flush();
    lost = pictureGone;
    // Nothing is drawn behind the camera: `startAr` shows the newest after.
    if (inAr()) course.stop();
  };
  const sinceOpened = (): string => seconds(now() - openedAt);

  /** Puts a splat in the picture and says how long that took. */
  async function show(ply: Blob, step: number, carry: RunCarry): Promise<void> {
    const from = now();
    const first = store.getState().shows !== "splat";
    await view?.show(ply);
    if (stop.signal.aborted) return;
    numbers.renewed(step, now() - from);
    if (step > (store.getState().kept?.step ?? 0)) {
      kept = ply;
      keeper?.splat({ ply, step, carry, over: null, result: null });
    }
    if (first)
      log.line(`first splat in the picture ${sinceOpened()} after the file`);
    store.dispatch(A.splatShown(step));
  }

  function hear(message: FromLive): void {
    switch (message.type) {
      case "stage":
        store.dispatch(A.stageReached(message));
        return;
      case "step":
        if (store.getState().phase === "preparing") {
          log.line(`first steps done ${sinceOpened()} after the file`);
          left = NO_TIME;
          workedTo = now();
        }
        if (inAr()) course.steps(message.step - store.getState().step);
        store.dispatch(A.stepped(message));
        // The AR measurement's run has no end to count down to.
        if (store.getState().phase === "training" && !deps.switches.besideAr)
          readTime(worked(), message.step / message.until);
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
        show(message.ply, message.step, message.carry).then(
          acknowledge,
          (err: unknown) =>
            fail(`The splat could not be shown (${errorText(err)}).`),
        );
        return;
      }
      case "ended": {
        const { result, ply, carry } = message;
        store.dispatch(A.ended(result));
        kept = ply;
        const over = store.getState().enough ? "enough" : "itself";
        const { step } = result;
        keeper?.splat({ ply, step, carry, over, result }, "now");
        // It is over for good, so the card's memory goes back.
        worker?.terminate();
        worker = null;
        show(ply, step, carry)
          .catch((err: unknown) =>
            log.line(`the splat could not be shown: ${errorText(err)}`),
          )
          .finally(() => log.line(numbers.line(result)));
        return;
      }
      case "failed":
        fail(message.say);
        return;
      case "note":
        log.line(message.text);
    }
  }

  function theWorker(): LiveWorker {
    if (worker === null) {
      worker = deps.spawn();
      worker.onmessage = ({ data }) => hear(data);
      worker.onerror = ({ message }) =>
        fail(`The trainer stopped unexpectedly (${message ?? "no reason"}).`);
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
  async function comeBack(from: RunKeeper): Promise<boolean> {
    store.dispatch(A.earlierRun("looking"));
    const found = await from.look();
    const atStart = () =>
      !stop.signal.aborted && store.getState().phase === "start";
    if (!atStart()) return false;
    switch (found.kind) {
      case "found":
        break;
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
    const [part] = found.run.parts;
    if (part === undefined) return false;
    try {
      await showReturned(part);
    } catch (err) {
      view?.dispose();
      view = null;
      log.line(
        `the splat of an earlier visit could not be shown: ${errorText(err)}`,
      );
      store.dispatch(A.earlierRun("not-shown"));
      return false;
    }
    if (!atStart()) return false;
    const { start, splat } = part;
    const { stopped } = found.run;
    returned = start;
    ({ source, name: recording } = start);
    kept = splat.ply;
    carried = splat.carry;
    log.resume(found.run.log);
    const { step, over, result } = splat;
    log.line(
      `came back at step ${String(step)}, ${new Date().toISOString()}, ${over === null ? `stopped ${String(stopped)} in a row` : "over and not saved"}; the times count from here`,
    );
    const until = start.job.maxIters;
    store.dispatch(
      A.cameBack({ step, until, over, result, stopped, pieces: start.pieces }),
    );
    return true;
  }

  async function showReturned({ start, splat }: FoundPart): Promise<void> {
    openedAt = now();
    const [photo] = start.photos;
    const [first] = start.job.photos;
    if (photo === undefined || first === undefined) throw new Error("no photo");
    view = newView();
    // The first photo stands where the view begins, until the splat is there.
    view.begin(await deps.decode(photo), first.pose, first.camera);
    if ((await within(view.show(splat.ply), SHOW_MS)) === "late")
      throw new Error("it took too long");
  }

  /** Trains `start`, from its beginning or from the splat that is kept. */
  function train(start: RunStart, from?: RunCarry & { step: number }): void {
    const { job, bend, photos } = start;
    theWorker().postMessage({
      ...{ type: "open", setup: start.setup, job, photos },
      ...(bend === undefined ? {} : { bend }),
      ...(from === undefined || kept === null
        ? {}
        : { resume: { ...from, ply: kept } }),
    });
  }

  async function resume(): Promise<void> {
    const start = returned;
    const step = store.getState().kept?.step;
    store.dispatch(A.wentOn());
    if (store.getState().phase !== "preparing") return;
    if (start === null || carried === null || step === undefined) return;
    returned = null;
    log.line(`going on from step ${String(step)}`);
    // Noted before the card is touched, for the case that this ends the page.
    await keeper?.goOn();
    const found = await deps.probe();
    if (stop.signal.aborted || store.getState().phase !== "preparing") return;
    if (found.kind === "no-webgpu" || found.kind === "no-adapter")
      return fail("This browser cannot train right now.");
    // Whether AR is measured is this visit's address's to say.
    const { besideAr: _, ...switches } = start.setup.switches;
    const { besideAr } = deps.switches;
    train(
      {
        ...start,
        setup: {
          ...start.setup,
          switches: { ...switches, ...(besideAr ? { besideAr } : {}) },
        },
      },
      { ...carried, step },
    );
  }

  /** Lets go of a run that came back: another recording takes its place. */
  function clear(): void {
    view?.dispose();
    view = null;
    kept = carried = returned = source = null;
    numbers = createRunNumbers();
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
        store.dispatch(A.stageReached({ stage: "lining-up", done }));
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
  ): Promise<void> {
    const was = store.getState().phase;
    store.dispatch(A.opening());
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
    const [stretch] = pieces;
    const refuse = (reason: string): void => {
      log.line(`recording refused: ${reason}`);
      store.dispatch(A.refused(recordingRefusal(reason)));
    };
    if (stretch === undefined) {
      return refuse("The recording has too few photos to train on.");
    }
    const found = await deps.probe();
    const card = jobForCard(
      ...([inputs, stretch, 1, settings] as const),
      "limits" in found ? found.limits : undefined,
    );
    if (card.kind === "too-small") return refuse(card.detail);
    const { job } = card;
    log.line(
      `${String(inputs.census.frames)} photos over ${inputs.census.pathM.toFixed(0)} m in ${String(pieces.length)} pieces, the first one trains on ${String(job.photos.filter((p) => p.train).length)} and is scored on ${String(job.evalFrames.length)}; read in ${sinceOpened()}`,
    );
    store.dispatch(A.opened({ pieces: pieces.length }));

    const [first] = job.photos;
    if (first === undefined) return refuse("The recording has no photos.");
    try {
      view = newView();
      // Alone and before the others, so that it is there at once.
      const [blob] = await deps.readPhotos(file, [first.entry]);
      if (blob === undefined) throw new Error("no photo");
      const photo = await deps.decode(blob);
      if (stop.signal.aborted) return photo.close();
      view.begin(photo, first.pose, first.camera);
      store.dispatch(A.photoShown());
      log.line(`first picture ${sinceOpened()} after the file`);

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
      } = await placed({
        ...{ recording: file, inputs, planned: stretch, job, photos },
      });
      // A run that failed meanwhile must not start a new worker.
      if (stop.signal.aborted || store.getState().phase === "failed") return;
      const poses = posesFile({
        ...{ photos: message.job.photos, folder: inputs.folder, positions },
        ...("bend" in message ? { bend: message.bend } : {}),
      });
      const { frames, pathM, frameWidth, frameHeight } = inputs.census;
      source = {
        census: { frames, pathM, frameWidth, frameHeight },
        line: deps.line(inputs.captures),
        stretch: summaryOf(stretch),
        ...{ positions, file: positionsFile, poses },
      };
      const start = {
        ...{ name: recording, setup, ...message, source },
        pieces: pieces.length,
      };
      train(start);
      keeper?.begin(start);
    } catch (err) {
      fail(`The recording could not be opened (${errorText(err)}).`);
    }
  }

  return {
    open,
    name: () => recording,
    resume,
    pause() {
      asked(A.paused(), { type: "pause", paused: true }, "paused");
      if (store.getState().phase === "paused") keeper?.flush();
    },
    goOn: () =>
      asked(A.continued(), { type: "pause", paused: false }, "continued"),
    goodEnough() {
      const { phase } = store.getState();
      asked(A.goodEnough(), { type: "finish" }, "good enough");
      if (phase === "returned") keeper?.enough();
    },
    hidden: () => keeper?.flush(),
    saved: () => void keeper?.saved(),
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
        await show(latest.ply, latest.step, latest.carry).catch(
          (err: unknown) =>
            fail(`The splat could not be shown (${errorText(err)}).`),
        );
    },
    pack() {
      const splat = store.getState().kept;
      if (kept === null || splat === null || source === null) return null;
      const { file, stretch, positions, poses, ...walk } = source;
      return filesOf(kept).then(({ ply, spz }) =>
        livePackage(
          { ...walk, settings },
          [
            {
              ...{ stretch, positions, poses, result: splat.result },
              splat: { file: spz ?? ply, kind: spz === null ? "ply" : "spz" },
              positionsFile: file,
            },
          ],
          log.text(),
        ),
      );
    },
    files: () =>
      kept === null || store.getState().kept === null
        ? null
        : editorFiles(kept),
    pictureLost: () => fail("The device took the picture's memory back.", true),
    dispose() {
      stop.abort();
      course.stop();
      worker?.terminate();
      view?.dispose();
    },
  };
}
