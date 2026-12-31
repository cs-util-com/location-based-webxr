/**
 * The live page's trainer, as its worker runs it: builds the graphics
 * programs before there is a recording, makes the start splats, trains one run
 * that can be held and ended early, and hands the page the splat as it grows.
 * The changed Splat.js trainer, the photo decoder and the clock come in, so
 * the order of things is testable without a graphics card.
 *
 * @see live-trainer.ts.md
 */

import type { LensBend } from "../splat-trainer/camera-lens.js";
import type { WindowJob } from "../splat-trainer/splat-inputs.js";
import {
  MEMORY_RAN_OUT,
  saysMemoryRanOut,
} from "../splat-trainer/trainer-adapter.js";
import type { DecodedPhoto } from "../splat-trainer/worker-train.js";
import { evenlySpaced } from "gps-plus-slam-app-framework/utils/spacing";
import { FINISH_STEPS, REUSE, SETTLE_STEPS } from "./run-plan.js";
import { packedPhoto, trainerCamera, trainSize } from "./live-photos.js";
import type { LiveSwitches } from "./live-switches.js";
import type { GpuContext } from "./splat-js/context.js";
import type { GSTrainer, TrainerOptions } from "./splat-js/trainer.js";
import {
  type FileFrame,
  splatFile,
  type SplatValues,
  splatValues,
} from "./splat-file.js";
import { startModel } from "./start-model.js";
import { type RunSpeed, Stillness, train } from "./train-loop.js";

/** What the page tells the worker. */
export type ToLive =
  /** Build the graphics programs now. */
  | { readonly type: "warm"; readonly setup: LiveSetup }
  | {
      readonly type: "open";
      readonly setup: LiveSetup;
      readonly job: WindowJob;
      /** One for each photo of the job, in its order. */
      readonly photos: readonly Blob[];
      /** The lens the photos were taken with, when the job's cameras are for
       *  photos freed from it. */
      readonly bend?: LensBend;
      /** The splat to go on from; without it the run begins. */
      readonly resume?: ResumeFrom;
      /** A run that was over is made sharper: splats that show nothing are
       *  moved more often, and more of them at once. */
      readonly reuse?: true;
    }
  | { readonly type: "pace"; readonly share: number }
  | { readonly type: "moving"; readonly moving: boolean }
  /** The page has shown the splat or set it aside during AR. */
  | { readonly type: "shown" }
  | { readonly type: "pause"; readonly paused: boolean }
  /** "Good enough": a few steps more, then the end. */
  | { readonly type: "finish" };

/** What going on needs to know of the run, beside the splat itself. */
export interface RunCarry {
  /** The scene's size, m: every step size of a place hangs on it. */
  readonly radius: number;
  /** The step at which splats were added last; 0 before the first time. */
  readonly lastRefine: number;
}
/** A splat this page trained, and the step it was then at. */
interface ResumeFrom extends RunCarry {
  readonly ply: Blob;
  readonly step: number;
}

/** What is known before there is a recording. */
export interface LiveSetup {
  readonly switches: LiveSwitches;
  readonly maxSplats?: number;
}

export interface RunResult {
  readonly step: number;
  readonly splats: number;
  /** Sharpness at the photos held out of training, dB; null without any. */
  readonly heldOutDb: number | null;
  /** The same at some of the photos trained on. */
  readonly atCameraDb: number;
  readonly photosUsed: number;
  readonly speed: RunSpeed;
}

/** What the worker does before the first step. */
export type LiveStage = "photos" | "start" | "card";

/** What the worker tells the page. */
export type FromLive =
  | { readonly type: "stage"; readonly stage: LiveStage; readonly done: number }
  | {
      readonly type: "step";
      readonly step: number;
      /** Where the plan (0) or the finish began, and where it ends. */
      readonly from: number;
      readonly until: number;
    }
  /** A splat to show: the start splats at step 0. */
  | {
      readonly type: "splat";
      readonly step: number;
      readonly ply: Blob;
      readonly carry: RunCarry;
    }
  | {
      /** The run is over for good. */
      readonly type: "ended";
      readonly result: RunResult;
      readonly ply: Blob;
      readonly carry: RunCarry;
    }
  /** `card`: the graphics card is gone or was never there, which says nothing
   *  about the piece. */
  | { readonly type: "failed"; readonly say: string; readonly card?: true }
  /** For the log. */
  | { readonly type: "note"; readonly text: string };

export interface LiveTrainerDeps {
  readonly createGpu: () => Promise<GpuContext>;
  readonly createTrainer: (opts: TrainerOptions) => Promise<GSTrainer>;
  /** `photo` as opaque RGBA at the size `sizeOf` gives for its own. */
  readonly decode: (
    photo: Blob,
    sizeOf: (
      width: number,
      height: number,
    ) => { readonly width: number; readonly height: number },
  ) => Promise<DecodedPhoto>;
  readonly now: () => number;
  readonly breathe: () => Promise<void>;
}

/** The part of the plan that trains on small photos. */
const SMALL_SHARE = 0.6;
/** The colour degree the run reaches, one degree in 1,000 steps. */
const COLOUR_DEGREE = 3;
/** Colour numbers a channel of a splat has then. */
const COLOUR_NUMBERS = (COLOUR_DEGREE + 1) ** 2 - 1;
/** Times the usual step size at the start of the plan and at its end. */
const STEP_SIZES = { scale: [4, 1], turn: [4, 1], opacity: [2, 1] } as const;
/** The most a splat's longest axis may be of its shortest. The discs start at
 *  4; with 8 the lines in the picture came back. */
const THIN_LIMIT = 5;
/** So many of the photos trained on are scored at the end: all of them
 *  would take ten seconds on a phone, and the held-out ones decide. */
const SCORED_PHOTOS = 24;
/** As Splat.js's own session does it: not before the first step, and so many
 *  steps apart. */
const REFINE_FROM = 1500;
const REFINE_EVERY = 2500;

/** The browser gave no graphics device. */
class NoCardError extends Error {}

const errorText = (err: unknown): string =>
  err instanceof Error ? err.message : String(err);
const seconds = (s: number): string => `${s.toFixed(1)} s`;

function trainerOptions(
  gpu: GpuContext,
  { switches, maxSplats }: LiveSetup,
  planned: number,
  /** Steps already made. */
  done = 0,
  reuse = false,
): TrainerOptions {
  const halfUntil = Math.round(SMALL_SHARE * planned);
  return {
    ...{ gpu, maxIters: planned, camOpt: false, expComp: false },
    ...(maxSplats === undefined ? {} : { maxSplats }),
    shDeg: COLOUR_DEGREE,
    // Past them, the small photos would take their memory for nothing.
    ...(switches.small && done < halfUntil ? { halfUntil } : {}),
    ...(switches.steps ? { stepSizes: { until: planned, ...STEP_SIZES } } : {}),
    ...(switches.round ? { blobRatio: THIN_LIMIT } : {}),
    ...(reuse ? { moveCap: REUSE.share } : {}),
  };
}

/** One splat before one tiny photo. */
const TINY = {
  model: () => {
    const data = new Float32Array(16);
    data.set([0, 0, 2, -3, -3, -3, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    return { data, n: 1 };
  },
  camera: {
    ...{ R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] },
    ...{ f: 16, fy: 16, cx: 16, cy: 16, imgIdx: 0 },
  },
};

/** The splats of a run that came back, in place of new ones. Throws where they
 *  cannot be trained on. */
async function takenUp(
  resume: ResumeFrom | undefined,
  frame: Pick<FileFrame, "f" | "cameras" | "dilate">,
): Promise<SplatValues & Pick<RunCarry, "radius">> {
  if (resume === undefined) throw new Error("there is nothing to go on from.");
  const values = splatValues(await resume.ply.arrayBuffer(), frame);
  // Fewer or more would be laid out wrongly on the card, without a word.
  if (values.shK !== COLOUR_NUMBERS)
    throw new Error(`the splat file has ${String(values.shK)} colour numbers.`);
  return { ...values, radius: resume.radius };
}

/** The worker's side of the page: hears `ToLive`, says `FromLive`. */
export function createLiveTrainer(
  post: (message: FromLive) => void,
  deps: LiveTrainerDeps,
): (message: ToLive) => void {
  const stillness = new Stillness();
  const { now } = deps;
  const note = (text: string): void => post({ type: "note", text });
  let failed = false;
  /** The card or the library said that memory ran out. */
  let memoryRanOut = false;
  const fail = (why: string, card = false): void => {
    if (failed) return;
    failed = true;
    const memory = memoryRanOut || saysMemoryRanOut(why);
    if (memory) note(`stopped: ${why}`);
    post({
      type: "failed",
      say: memory ? MEMORY_RAN_OUT : `Training stopped: ${why}`,
      ...(card && !memory ? { card } : {}),
    });
  };

  let engine: Promise<{ gpu: GpuContext; trainer: GSTrainer }> | null = null;
  /** The device and the graphics programs; built once. */
  function start(setup: LiveSetup) {
    engine ??= (async () => {
      const from = now();
      const gpu = await deps.createGpu().catch((err: unknown) => {
        throw new NoCardError(errorText(err));
      });
      gpu.onLost = (info) =>
        fail(
          `the graphics card stopped (${info?.message ?? "no reason"}).`,
          true,
        );
      // One lost before that line has nobody left to tell it.
      if (gpu.lost) gpu.onLost(undefined);
      let told = false;
      gpu.device.addEventListener("uncapturederror", ({ error }) => {
        // The kind says it where a browser's words do not.
        const kind = error?.constructor?.name ?? "";
        const text = `${kind} ${error?.message ?? "unknown"}`.slice(0, 300);
        if (saysMemoryRanOut(text)) {
          // Steps on a buffer that was never made train nothing.
          memoryRanOut = true;
          fail(text);
          return;
        }
        // Only the first is told: the rest follow from it, by the thousand.
        if (!told) note(`graphics card error: ${text}`);
        told = true;
      });
      const trainer = await deps.createTrainer(trainerOptions(gpu, setup, 1));
      // A program can be built only at its first use, so one step is made.
      const { entriesCap, opts } = trainer;
      trainer.entriesCap = 4096;
      const photo = { tw: 32, th: 32, packed: new Uint32Array(1024).fill(~0) };
      trainer.setup(TINY.model(), [TINY.camera], [photo], 32, 32, 1);
      trainer.stepOnce();
      await gpu.device.queue.onSubmittedWorkDone();
      trainer.dispose();
      trainer.entriesCap = entriesCap;
      trainer.opts = opts;
      trainer.iter = trainer.pixelsSeen = 0;
      note(`graphics programs built in ${seconds((now() - from) / 1000)}`);
      return { gpu, trainer };
    })();
    return engine;
  }

  let shown: () => void = () => {};
  /** Ends the run soon; there once it trains. */
  let finish: () => void = () => {};

  async function open(message: Extract<ToLive, { type: "open" }>) {
    const { job, photos, bend, setup, resume, reuse = false } = message;
    // Built meanwhile, where it is not already; what it throws is met below.
    const building = start(setup);
    building.catch(() => {});

    const photosFrom = now();
    const images: DecodedPhoto[] = [];
    for (const [i, photo] of photos.entries()) {
      images.push(
        await deps.decode(photo, (width, height) =>
          trainSize(photos.length, width, height, job.photoBudgetBytes),
        ),
      );
      post({ type: "stage", stage: "photos", done: (i + 1) / photos.length });
    }
    const [first] = images;
    if (first === undefined) throw new Error("the recording has no photos.");
    note(
      `${String(images.length)} photos of ${String(first.width)} x ${String(first.height)} ready in ${seconds((now() - photosFrom) / 1000)}`,
    );

    const cameras = job.photos.map((p, i) =>
      trainerCamera(p.camera, images[i]?.width ?? first.width, i),
    );
    const frame: Omit<FileFrame, "dilate"> = {
      f: cameras[0]?.f ?? 1,
      cameras: job.photos.map((p) => p.pose.position),
      keepM: setup.switches.far ? null : job.keepM,
      trained: job.trainPositions,
    };
    const show = async (
      step: number,
      values: SplatValues,
      dilate: number,
      carry: RunCarry,
    ) => {
      const { ply } = splatFile(values, { ...frame, dilate });
      const seen = new Promise<void>((resolve) => (shown = resolve));
      post({ type: "splat", step, ply, carry });
      await seen;
    };
    /** Makes the start splats, and shows them before the card is even asked. */
    const begin = () => {
      post({ type: "stage", stage: "start", done: 0 });
      const startFrom = now();
      const made = startModel(job, images, {
        discs: setup.switches.discs,
        ...(bend === undefined ? {} : { bend }),
      });
      note(
        `${String(made.n)} start splats, ${made.discs > 0 ? `${String(made.discs)} of them discs` : "round ones, as the library makes them"}, in ${seconds((now() - startFrom) / 1000)}`,
      );
      const model = { ...made, sh: null, shK: 0 };
      // The trainer's own correction for thin splats, which is not there yet.
      const carry = { radius: made.radius, lastRefine: 0 };
      return { model, seen: show(0, model, 0.1, carry) };
    };
    const started = resume === undefined ? begin() : null;

    post({ type: "stage", stage: "card", done: 0 });
    const { gpu, trainer } = await building;
    const cardFrom = now();
    const model =
      started?.model ??
      (await takenUp(resume, { ...frame, dilate: trainer.dilate }));
    trainer.opts = trainerOptions(
      ...([gpu, setup, job.maxIters, resume?.step, reuse] as const),
    );
    trainer.setup(
      model,
      cameras,
      job.photos.map((p, i) => packedPhoto(images[i] ?? first, p.camera, bend)),
      first.width,
      first.height,
      model.radius,
    );
    images.length = 0;
    if (resume !== undefined) {
      trainer.iter = trainer.adamT0 = resume.step;
      trainer.lastRefine = resume.lastRefine;
      note(
        `goes on from step ${String(resume.step)} with ${String(model.n)} splats, the last ones added at step ${String(resume.lastRefine)}`,
      );
    }
    const carry = (): RunCarry => ({
      radius: model.radius,
      lastRefine: trainer.lastRefine,
    });
    const heldOut = job.photos.flatMap((p, i) => (p.train ? [] : [i]));
    const trained = job.photos.flatMap((p, i) => (p.train ? [i] : []));
    trainer.excluded = new Set(heldOut);
    await gpu.device.queue.onSubmittedWorkDone();
    note(`graphics card ready in ${seconds((now() - cardFrom) / 1000)}`);
    await started?.seen;

    const steps = {
      get iter() {
        return trainer.iter;
      },
      stepOnce: () => trainer.stepOnce(),
      done: () => gpu.device.queue.onSubmittedWorkDone(),
    };
    const meanDb = async (which: readonly number[]): Promise<number | null> => {
      let sum = 0;
      for (const i of which) {
        // Scoring is work for the card too: paused or at share 0 it waits.
        if (stillness.stopped) await stillness.still();
        sum += await trainer.evalCamPsnr(i);
      }
      return which.length === 0 ? null : sum / which.length;
    };
    const planned = job.maxIters;
    const tending = reuse
      ? { every: REUSE.every, until: REUSE.until * planned }
      : { every: REFINE_EVERY, until: Infinity };
    // The AR measurement takes as long as it takes: its run ends only by
    // "Good enough", past the plan with the plan's last step sizes.
    let end = setup.switches.besideAr ? Infinity : planned;
    let finishFrom: number | null = null;
    finish = () => {
      finishFrom = trainer.iter;
      end = Math.min(end, finishFrom + FINISH_STEPS);
      note(
        `finish: ${String(end - finishFrom)} steps from step ${String(finishFrom)}`,
      );
    };
    note(
      `planned: ${String(planned)} steps${end > planned ? ", and on until it is ended by hand" : ""}`,
    );
    let begun = false;
    const speed = await train(steps, {
      ...{ now, stillness, breathe: deps.breathe, until: () => end },
      onStep: (step) => {
        if (!begun) note("first step");
        begun = true;
        post({
          ...{ type: "step", step, from: finishFrom ?? 0 },
          until: finishFrom === null ? planned : end,
        });
      },
      renew: async (step) => {
        const values = await trainer.readGaussians();
        await show(step, values, trainer.dilate, carry());
      },
      tend: (step) =>
        finishFrom !== null || step > planned - SETTLE_STEPS
          ? Promise.resolve(false)
          : tend(trainer, step, tending),
    });
    const heldOutDb = await meanDb(heldOut);
    const atCameraDb = await meanDb(evenlySpaced(trained, SCORED_PHOTOS));
    // A card that dropped the work counts no error, an endlessly good score.
    const scored = (db: number | null): db is number =>
      db !== null && Number.isFinite(db);
    if (!scored(atCameraDb) || (heldOut.length > 0 && !scored(heldOutDb))) {
      fail("the graphics card gave no result that can be scored.");
      return;
    }
    const { ply, splats } = splatFile(await trainer.readGaussians(), {
      ...frame,
      dilate: trainer.dilate,
    });
    post({
      ...{ type: "ended", ply, carry: carry() },
      result: {
        ...{ step: trainer.iter, splats, speed, heldOutDb, atCameraDb },
        photosUsed: trained.length,
      },
    });
  }

  /**
   * Where splats are added, moved and removed between two steps: the library's
   * own rule. True when it did something.
   */
  async function tend(
    trainer: GSTrainer,
    step: number,
    { every, until }: { readonly every: number; readonly until: number },
  ): Promise<boolean> {
    if (step <= REFINE_FROM || step >= until) return false;
    if (step - trainer.lastRefine < every) return false;
    trainer.lastRefine = step;
    const { moved, grown } = await trainer.refine();
    if (moved + grown === 0) return false;
    note(
      `step ${String(step)}: ${String(grown)} splats added, ${String(moved)} moved`,
    );
    return true;
  }

  return (message) => {
    const caught = (err: unknown): void =>
      fail(errorText(err), err instanceof NoCardError);
    switch (message.type) {
      case "warm":
        // Why it failed is told when a recording is opened.
        start(message.setup).catch(() => {});
        return;
      case "open":
        open(message).catch(caught);
        return;
      case "pace":
        stillness.pace(message.share);
        return;
      case "moving":
        stillness.move(message.moving);
        return;
      case "shown":
        shown();
        return;
      case "pause":
        stillness.pause(message.paused);
        return;
      case "finish":
        // The end first: the loop goes on the moment nothing holds it.
        finish();
        stillness.pause(false);
    }
  };
}
