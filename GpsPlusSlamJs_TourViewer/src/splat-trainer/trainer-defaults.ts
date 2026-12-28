/**
 * The splat trainer's tuning values, in one place. The window length and
 * the steps per frame are measured (over the ranges named); every
 * other value is PROVISIONAL, picked before the sweep that is to settle it
 * has run. Each names its range and what would move it.
 *
 * @see trainer-defaults.ts.md
 */

/** The tuning a frame selection, window plan and budget read. */
export interface TrainerSettings {
  /** Speed above which two consecutive captures are a tracking jump, not
   *  a walk (m/s). Swept 2 / 3 / 5. A walk is about 1.4 m/s; lower
   *  would split brisk walks, higher would let a relocalisation through. */
  readonly jumpSpeedMPerS: number;
  /** Every n-th capture is held out for evaluation, never trained on.
   *  Swept 4 / 8 / 16: fewer hold-outs starve the score, more starve the
   *  training. */
  readonly holdoutEvery: number;
  /** Below this many hold-outs a window borrows its neighbours'.
   *  Swept 3 / 5 / 8. */
  readonly minHoldouts: number;
  /** A window's length along the walk (m): {@link PIECE_M}. */
  readonly windowM: number;
  /** Fewest training captures a window keeps (a shorter one is merged
   *  into its neighbour). */
  readonly minFrames: number;
  /** Most training captures a window trains on: of more, this many spread
   *  evenly. A window is never cut for the number of its photos. */
  readonly maxFrames: number;
  /** How far, as a fraction of `windowM`, a window also trains on its
   *  neighbours' captures: {@link REACH_M}. */
  readonly overlapFraction: number;
  /** Range within which a capture claims the splats it sees (m). Swept
   *  20 / 40 / 80. */
  readonly ownRangeM: number;
  /** A window keeps splats within this fraction of the background shell's
   *  distance from one of its cameras. Swept 0.5 / 0.8 / 1.0. */
  readonly keepFraction: number;
  /** Training steps per training capture, where `minIterations` and
   *  `maxIterations` leave room: in a computer's sharper version. Measured
   *  against 300: double the steps improved only the training views,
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
  /** The part of the photo memory that the target and the card allow together
   *  which is used; all of it when absent. */
  readonly photoMemoryShare?: number;
  /** Shortest photo side the trainer may scale down to (px); below it
   *  fewer photos are taken instead. The GPU trainer counts the
   *  larger of this and Splat.js's own floor (320 px on the longer side:
   *  240 px short for 4:3 photos, 180 px for 16:9), so at 128 it binds
   *  only for photos wider than 2.5:1 and is inert for camera photos; of
   *  the range 64 / 128 / 256 only 256 changes how many photos a
   *  small card takes (4:3 and wider). Kept as the knob that raises the floor. */
  readonly minShortSidePx: number;
  /** Steps measured before a time estimate is shown: earlier ones carry
   *  shader compilation and warm-up. */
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
  /** A first try trains for at most this long (s); "train again" scales
   *  it. Picked, not swept: 3000 steps took minutes on the graphics cards
   *  measured so far, whatever the number of photos. */
  readonly deadlineS: number;
  /** Loading the trainer library and preparing the graphics card
   *  (uploading the photos, seeding) may take at most this long (s)
   *  together, one cap from the worker's start, before the stretch fails
   *  in words; "train again" scales it. Picked, not measured: it grows with the
   *  photos, and 300 s, picked for 100 of them, may cut off a slow
   *  integrated card that gets 300; 900 s leaves the creator watching a
   *  stuck print for a quarter of an hour; 600 s sits between. A measured
   *  upload time on a slow card would replace it. */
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

/** Training steps of a stretch's first version, on any device: something to
 *  look at soon. A sharper version is made on request, with more
 *  (`sharper-settings.ts`). */
export const FIRST_STEPS = 3000;

/**
 * How much of the walk one training covers (m), on any device: THE length of
 * a piece, and the only place it is written. One training over up to 90 m
 * showed photos it never saw 0.55 dB better than its parts of 30 m, with a
 * third of the steps in all and fewer holes. A whole walk of about 370 m scored
 * higher still, but looked softer than its parts of 90 m: all its photos share
 * the same memory, so each is trained smaller, and its splats are spread thinner.
 */
export const PIECE_M = 90;

/** How far a piece also trains on its neighbours' photos (m), so that no seam
 *  shows. A length on the ground: it does not grow with the piece. */
const REACH_M = 7.5;

/** The provisional defaults (see the module comment). */
export const TRAINER_DEFAULTS: TrainerSettings = Object.freeze({
  jumpSpeedMPerS: 3,
  holdoutEvery: 8,
  minHoldouts: 5,
  windowM: PIECE_M,
  minFrames: 20,
  maxFrames: 300,
  overlapFraction: REACH_M / PIECE_M,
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

/** Steps a phone is given one second for. A phone slower than this does
 *  not finish a stretch in time. */
const PHONE_STEPS_PER_S = 3;

/** A phone's `prepareCapS`. PROVISIONAL: up to 100 photos took 18 to 39 s to
 *  prepare on a laptop, 300 may take three times that, and a phone may be ten
 *  times slower (assumed): up to 1170 s. */
const PHONE_PREPARE_CAP_S = 1800;

/**
 * The settings a phone trains with: {@link TRAINER_DEFAULTS} with only
 * what differs. The steps are the same for every stretch, the reach into the
 * neighbour stays the same length, and the time limit grows with the steps.
 */
export function phoneSettings(values: PhoneValues): TrainerSettings {
  return {
    ...TRAINER_DEFAULTS,
    windowM: values.metres,
    overlapFraction: REACH_M / values.metres,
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
