/**
 * The splat page's tuning values for a run, in one place. The window length and
 * the steps per frame are measured (over the ranges named); every
 * other value is PROVISIONAL, picked before the sweep that is to settle it
 * has run. Each names its range and what would move it.
 *
 * @see trainer-defaults.ts.md
 */

import {
  PIECE_REACH_M,
  WALK_WINDOW_DEFAULTS,
  type WalkWindowSettings,
} from "gps-plus-slam-app-framework/ar/walk-window-settings";

/** The tuning ownership and the budgets read, on top of what cuts the walk
 *  into pieces (`WalkWindowSettings`, the framework's). */
export interface TrainerSettings extends WalkWindowSettings {
  /** Range within which a capture claims the splats it sees (m). Swept
   *  20 / 40 / 80. */
  readonly ownRangeM: number;
  /** A window keeps splats within this fraction of the background shell's
   *  distance from one of its cameras. Swept 0.5 / 0.8 / 1.0. */
  readonly keepFraction: number;
  /** Training steps per training capture, where `minIterations` and
   *  `maxIterations` leave room. Measured against 300: double the steps improved only the training views,
   *  held-out quality stayed flat. */
  readonly itersPerFrame: number;
  /** Fewest training steps for a window. */
  readonly minIterations: number;
  /** Most training steps for a window. */
  readonly maxIterations: number;
  /** Most splats a window grows to. Absent, Splat.js decides: four times
   *  what it starts with, at most 600,000. */
  readonly maxSplats?: number;
  /** Splat.js lets go of its own copies of the photos once the graphics
   *  card has them. Absent, it keeps them. */
  readonly lowMem?: true;
  /** The trainer's photo memory target (bytes), before the adapter's own
   *  limits cap it further. Splat.js shrinks its photos at its own
   *  700e6-byte budget, so the default plans with the same number. */
  readonly targetMemoryBytes: number;
  /** Bytes per photo pixel the memory budget counts: Splat.js counts 12
   *  (three float32 channels) against its budget. */
  readonly bytesPerPixel: number;
  /** Bytes per photo pixel the graphics card holds: Splat.js packs its
   *  training photos as RGBA8, one 32-bit word a pixel, in one buffer the
   *  card's binding and buffer limits apply to. */
  readonly gpuBytesPerPixel: number;
  /** Shortest photo side the trainer may scale down to (px); below it
   *  fewer photos are taken instead. The GPU trainer counts the
   *  larger of this and Splat.js's own floor (320 px on the longer side:
   *  240 px short for 4:3 photos, 180 px for 16:9), so at 128 it binds
   *  only for photos wider than 2.5:1 and is inert for camera photos; of
   *  the range 64 / 128 / 256 only 256 changes how many photos a
   *  small card takes (4:3 and wider). Kept as the knob that raises the floor. */
  readonly minShortSidePx: number;
  /** This, `deadlineS` and `prepareCapS` bind nothing any more: they are part
   *  of the job that a stored run holds (`../splat-live/kept-run-format.ts`). */
  readonly etaMinIterations: number;
  /** A depth sample seeds a training photo when it was taken within this
   *  many milliseconds of it. Picked, not swept: the recorder takes them
   *  in the same frame, so any value above a frame or two keeps them. */
  readonly depthMaxDtMs: number;
  /** Seeds from depth readings are merged per cube of this side (m).
   *  Picked, not swept: finer keeps more seeds than training needs. */
  readonly seedVoxelM: number;
  /** The background shell's distance from each camera along every pixel
   *  ray (m). Picked, not swept: beyond what the depth readings reach. */
  readonly shellDistanceM: number;
  /** One shell point per square of this side in pixels. */
  readonly shellGridPx: number;
  /** Every n-th training photo grows shell points. */
  readonly shellEveryPhoto: number;
  /** Shell points are merged per cube of this side (m). */
  readonly shellVoxelM: number;
  /** Seconds a run may train, and may prepare; see `etaMinIterations`. */
  readonly deadlineS: number;
  readonly prepareCapS: number;
  /** Held-out sharpness (dB) from which a stretch is good, and from which
   *  it is at least weak. Picked, not swept: they stand until the stretch
   *  judge is measured against people's ratings. Provisional and laxer
   *  than the stricter bars the trainer aims for (good at 21 dB held out and 27 dB at the
   *  camera with SSIM 0.70; not good under 19 dB held out or 25 dB at the
   *  camera): this judge reads held-out sharpness only, with no SSIM and
   *  no camera bar, until a measured judge replaces both. */
  readonly goodHeldOutDb: number;
  readonly weakHeldOutDb: number;
}

/** Training steps of a stretch, unless the page plans a longer run
 *  (`../splat-live/run-plan.ts`). */
const FIRST_STEPS = 3000;

/** What the library grows a model to at most when nobody says (`maxSplats`). */
export const LIBRARY_MAX_SPLATS = 600_000;

/** The provisional defaults (see the module comment). */
export const TRAINER_DEFAULTS: TrainerSettings = Object.freeze({
  ...WALK_WINDOW_DEFAULTS,
  ownRangeM: 40,
  keepFraction: 0.8,
  itersPerFrame: 150,
  minIterations: FIRST_STEPS,
  maxIterations: FIRST_STEPS,
  targetMemoryBytes: 700e6,
  bytesPerPixel: 12,
  gpuBytesPerPixel: 4,
  minShortSidePx: 128,
  etaMinIterations: 200,
  depthMaxDtMs: 200,
  seedVoxelM: 0.05,
  shellDistanceM: 40,
  shellGridPx: 48,
  shellEveryPhoto: 4,
  shellVoxelM: 1,
  deadlineS: 1200,
  prepareCapS: 600,
  goodHeldOutDb: 20,
  weakHeldOutDb: 16,
});

/** What the phone's address may set, in the units it is written in. */
export interface PhoneValues {
  /** Training steps per stretch. */
  readonly steps: number;
  /** Most splats per stretch. */
  readonly splats: number;
  /** Photo memory target, in megabytes. */
  readonly photomb: number;
  /** A stretch's length along the walk, in metres. */
  readonly metres: number;
  /** Most training photos per stretch. */
  readonly photos: number;
}

/** The phone's values without any in the address. PROVISIONAL: picked for
 *  the first trials, none measured on a recording. */
export const PHONE_VALUES: PhoneValues = Object.freeze({
  steps: FIRST_STEPS,
  splats: 250_000,
  photomb: 400,
  metres: TRAINER_DEFAULTS.windowM,
  photos: TRAINER_DEFAULTS.maxFrames,
});

/** Steps a phone is given one second for. */
const PHONE_STEPS_PER_S = 3;
/** A phone's `prepareCapS`. */
const PHONE_PREPARE_CAP_S = 1800;

/**
 * The settings a phone trains with: {@link TRAINER_DEFAULTS} with only
 * what differs. The steps are the same for every stretch, the reach into the
 * neighbour stays the same length.
 */
export function phoneSettings(values: PhoneValues): TrainerSettings {
  return {
    ...TRAINER_DEFAULTS,
    windowM: values.metres,
    overlapFraction: PIECE_REACH_M / values.metres,
    maxFrames: values.photos,
    minIterations: values.steps,
    maxIterations: values.steps,
    maxSplats: values.splats,
    lowMem: true,
    targetMemoryBytes: values.photomb * 1e6,
    deadlineS: Math.max(
      TRAINER_DEFAULTS.deadlineS,
      Math.ceil(values.steps / PHONE_STEPS_PER_S),
    ),
    prepareCapS: PHONE_PREPARE_CAP_S,
  };
}
