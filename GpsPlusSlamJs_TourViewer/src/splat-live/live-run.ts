/**
 * One run of the live page, from the chosen file to the last round: reads the
 * recording, takes the first piece of its walk, hands it to the trainer's
 * worker and passes on what comes back to the store, the view and the log. It
 * holds the kept splat and, during AR, the latest one awaiting display.
 *
 * @see live-run.ts.md
 */

import type { LineUp } from "../splat-trainer/line-up.js";
import { jobForCard } from "../splat-trainer/gpu-trainer.js";
import type {
  ReadProgress,
  SplatInputs,
  SplatInputsRead,
} from "../splat-trainer/recording-reader.js";
import type { WindowJob } from "../splat-trainer/splat-inputs.js";
import type { GpuProbe } from "../splat-trainer/trainer-adapter.js";
import type { TrainerSettings } from "../splat-trainer/trainer-defaults.js";
import type {
  PlannedWindow,
  WindowPlanner,
} from "../splat-trainer/window-plan.js";
import type { WalkedLine } from "../splat-view/splat-package-format.js";
import { createCourse, type RequestAr } from "./ar-course.js";
import { createRoundNumbers } from "./live-log.js";
import { livePackage } from "./live-package.js";
import { recordingRefusal } from "./live-refusals.js";
import { liveActions as A, type LiveState } from "./live-slice.js";
import type { LiveSwitches } from "./live-switches.js";
import type { FromLive, LiveSetup, ToLive } from "./live-trainer.js";
import type { LiveView } from "./live-view.js";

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
  /** Corrects the photos' positions first; absent, the recorded ones are
   *  trained on. */
  readonly lineUp?: () => Promise<LineUp>;
  readonly log: {
    begin(): void;
    line(text: string, keep?: boolean): void;
    text(): string;
  };
  readonly now: () => number;
}

export interface LiveRun {
  open(file: Blob): Promise<void>;
  continueRun(): void;
  startAr(request: RequestAr): Promise<void>;
  /** The package of the kept round, or null when there is none. */
  pack(): Promise<Blob> | null;
  /** The view's memory was taken back: the training ends too. */
  pictureLost(): void;
  dispose(): void;
}

const errorText = (err: unknown): string =>
  err instanceof Error ? err.message : String(err);
const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

export function createLiveRun(deps: LiveRunDeps): LiveRun {
  const { store, log, settings, now } = deps;
  const setup: LiveSetup = {
    switches: deps.switches,
    ...(settings.maxSplats === undefined
      ? {}
      : { maxSplats: settings.maxSplats }),
  };
  const numbers = createRoundNumbers();
  const stop = new AbortController();
  let worker: LiveWorker | null = null;
  let view: LiveView | null = null;
  let kept: Blob | null = null;
  let openedAt = 0;
  let lost = false;
  const inAr = () =>
    ["starting", "running"].includes(store.getState().ar.status);
  const course = createCourse(deps, (share) =>
    worker?.postMessage({ type: "pace", share }),
  );
  let newest: { ply: Blob; step: number } | null = null;
  let pending: (() => void) | null = null;
  function continueRun() {
    if (store.getState().phase !== "rest") return;
    store.dispatch(A.continued());
    worker?.postMessage({ type: "continue" });
  }
  let source: {
    readonly inputs: SplatInputs;
    readonly stretch: PlannedWindow;
    readonly positions: "recorded" | "corrected";
  } | null = null;

  /** The picture goes back to the kept round, which is what can be saved. */
  function showKept(): void {
    const round = store.getState().kept;
    if (kept === null || round === null) return;
    show(kept, round.step).catch((err: unknown) =>
      log.line(`the splat could not be shown: ${errorText(err)}`),
    );
  }

  /** Ends the run, and shows the kept round unless the picture is gone. */
  const fail = (say: string, pictureGone = false): void => {
    if (store.getState().phase === "failed" || stop.signal.aborted) return;
    log.line(`the run stopped: ${say}`, inAr());
    // The card's memory goes back at once; the picture stays.
    worker?.terminate();
    worker = null;
    store.dispatch(A.failed(say));
    lost = pictureGone;
    if (inAr()) {
      // Nothing is drawn behind the camera: `startAr` shows it afterwards.
      newest = null;
      course.stop();
      return;
    }
    if (!lost) showKept();
  };
  const sinceOpened = (): string => seconds(now() - openedAt);

  /** Puts a splat in the picture and says how long that took. */
  async function show(ply: Blob, step: number): Promise<void> {
    const from = now();
    const first = store.getState().shows !== "splat";
    await view?.show(ply);
    if (stop.signal.aborted) return;
    numbers.renewed(step, now() - from);
    if (first)
      log.line(`first splat in the picture ${sinceOpened()} after the file`);
    store.dispatch(A.splatShown());
  }

  function hear(message: FromLive): void {
    switch (message.type) {
      case "stage":
        store.dispatch(A.stageReached(message));
        return;
      case "step":
        if (store.getState().phase === "preparing") {
          log.line(`first steps done ${sinceOpened()} after the file`);
        }
        if (inAr()) course.steps(message.step - store.getState().step);
        store.dispatch(A.stepped(message));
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
        show(message.ply, message.step).then(acknowledge, (err: unknown) =>
          fail(`The splat could not be shown (${errorText(err)}).`),
        );
        return;
      }
      case "round": {
        const { result } = message;
        store.dispatch(A.roundEnded(result));
        const better = store.getState().kept === result;
        // Shown also when it is worse: then the kept one comes back.
        if (better) kept = message.ply;
        if (inAr()) {
          newest = { ply: message.ply, step: result.step };
          log.line(numbers.line(result, better));
          continueRun();
          return;
        }
        if (kept !== null) {
          show(kept, result.step)
            .catch((err: unknown) =>
              log.line(`the splat could not be shown: ${errorText(err)}`),
            )
            .finally(() => log.line(numbers.line(result, better)));
        }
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
  if (deps.switches.early) {
    // Not before the device is known to be able to: its words come first.
    void deps.probe().then((found) => {
      if (stop.signal.aborted) return;
      if (found.kind === "ready" || found.kind === "integrated") {
        theWorker().postMessage({ type: "warm", setup });
      }
    });
  }

  /** The job on corrected positions where that was asked for and works. */
  async function linedUp(
    job: WindowJob,
    photos: readonly Blob[],
    inputs: SplatInputs,
  ) {
    const plain = { job, photos, positions: "recorded" as const };
    if (deps.lineUp === undefined) return plain;
    const from = now();
    const onFraction = (done: number): void =>
      void store.dispatch(A.stageReached({ stage: "lining-up", done }));
    onFraction(0);
    try {
      const { corrected, said } = await (
        await deps.lineUp()
      )(
        { job, photos, projection: inputs.projectionMatrix },
        { signal: stop.signal, onFraction },
      );
      log.line(
        `positions ${said.used ? "corrected" : `not corrected: ${said.why ?? "no reason"}`}, ${seconds(now() - from)}`,
      );
      if (corrected === undefined) return plain;
      const byName = new Map(job.photos.map((p, i) => [p.name, photos[i]]));
      return {
        job: corrected.job,
        photos: corrected.job.photos.map(
          (p) => byName.get(p.name) ?? new Blob(),
        ),
        bend: corrected.bend,
        positions: "corrected" as const,
      };
    } catch (err) {
      log.line(`positions not corrected: ${errorText(err)}`);
      return plain;
    }
  }

  async function open(file: Blob): Promise<void> {
    store.dispatch(A.opening());
    if (store.getState().phase !== "reading") return;
    openedAt = now();
    log.begin();
    log.line(`recording of ${(file.size / 1e6).toFixed(0)} MB`);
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
      view = deps.makeView({
        onMoving: (moving) => {
          if (!inAr()) worker?.postMessage({ type: "moving", moving });
        },
        onGap: (ms) => numbers.gap(ms),
      });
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
      const ready = await linedUp(job, photos, inputs);
      // A run that failed meanwhile must not start a new worker.
      if (stop.signal.aborted || store.getState().phase === "failed") return;
      source = { inputs, stretch, positions: ready.positions };
      const { positions: _, ...message } = ready;
      theWorker().postMessage({ type: "open", setup, ...message });
    } catch (err) {
      fail(`The recording could not be opened (${errorText(err)}).`);
    }
  }

  return {
    open,
    continueRun,
    async startAr(request) {
      if (!deps.switches.besideAr || inAr()) return;
      store.dispatch(A.arRequested());
      if (!inAr()) return;
      worker?.postMessage({ type: "pace", share: 0 });
      worker?.postMessage({ type: "moving", moving: false });
      pending?.();
      continueRun();
      await course.run(request);
      if (stop.signal.aborted || lost) return;
      view?.repaint();
      if (store.getState().phase === "failed") return showKept();
      const latest = newest;
      newest = null;
      if (latest)
        await show(latest.ply, latest.step).catch((err: unknown) =>
          fail(`The splat could not be shown (${errorText(err)}).`),
        );
    },
    pack() {
      const round = store.getState().kept;
      if (kept === null || round === null || source === null) return null;
      const { inputs, stretch, positions } = source;
      return livePackage(
        {
          ...{ census: inputs.census, line: deps.line(inputs.captures) },
          ...{ stretch, kept: round, positions, settings },
        },
        kept,
        log.text(),
      );
    },
    pictureLost: () => fail("The device took the picture's memory back.", true),
    dispose() {
      stop.abort();
      course.stop();
      worker?.terminate();
      view?.dispose();
    },
  };
}
