# trainer-defaults.ts

## Purpose

The splat trainer's tuning values in one constants block, so a sweep
that settles them changes one file. `windowM` and `itersPerFrame` are
measured; every other value is PROVISIONAL until the sweep that measures
it has run.

## Public API

- `TrainerSettings` - the tuning read by the window plan
  (`walk-windows.ts`), ownership (`splat-ownership.ts`) and the budgets
  (`training-budget.ts`). Every function takes it as a parameter, so a
  test or a sweep passes its own values without touching the defaults.
- `PIECE_M` - the length of a piece of the walk (m), the only place it is
  written.
- `TRAINER_DEFAULTS` - the values below, frozen.
- `PhoneValues`, `PHONE_VALUES` - the five values the phone's address may
  set (`trainer-choice.ts`) and what they are without it, frozen.
- `phoneSettings(values) -> TrainerSettings` - `TRAINER_DEFAULTS` with what
  a phone changes, below. The values are trusted: `trainer-choice.ts`
  checks them.

## The values, their swept range, and what would move them

- `jumpSpeedMPerS` 3 (swept 2 / 3 / 5): a walk is about 1.4 m/s. Lower
  would cut brisk walks into pieces; higher would let a tracking
  relocalisation through as a step.
- `holdoutEvery` 8 (4 / 8 / 16): every 8th capture is for evaluation
  only. Fewer hold-outs give a noisy score, more starve training.
- `minHoldouts` 5 (3 / 5 / 8): a window with fewer borrows its
  neighbours'. A score that single frames still swing at 5 would raise
  it.
- `windowM` `PIECE_M` (90), on phones and computers. Measured with a phone's
  limits (250,000 splats, 400 MB of photos), one training of 3000 steps against
  as many steps for each of its parts:
  - up to 90 m against parts of 30 m: +0.55 dB on photos never trained on
    (four walks), and fewer holes, in a third of the time;
  - a whole walk against parts of 90 m: +0.47 dB (two walks: +0.83 on about
    370 m, +0.12 on the shorter), but **visibly softer** in the pictures: signs,
    stones and leaves lose detail. In the same memory its photos train at about
    half the width (186 against 351 to 411 pixels), and its splats are spread
    over the whole length. Decibels reward a soft picture where the exact place
    of an edge is uncertain, so the pictures decide here (judged by eye, one
    run each).
  - Nothing between 90 m and a whole walk is measured. More memory for photos
    would raise it; a device that cannot hold a piece's photos at a useful size
    would lower it.
- `minFrames` 20: a shorter window joins its neighbour.
- `maxFrames` 300: a window with more trains on that many, spread evenly; it
  is never cut for the number of its photos. More photos in the same memory
  are smaller photos.
- `maxSplats` absent: Splat.js then grows a window to four times the splats
  it starts with, at most 600,000 (`src/gs/trainer.js` at the pinned
  commit).
- `overlapFraction` 7.5 m of `windowM`: how far into its neighbours a window
  trains, as a fraction. The reach is a length on the ground and stays the
  same whatever the length of a window. Visible seams
  would raise it; memory pressure would lower it.
- `ownRangeM` 40 (20 / 40 / 80): a camera claims the splats it sees within
  this range first.
- `keepFraction` 0.8 (0.5 / 0.8 / 1.0): a window keeps splats within this
  fraction of the background shell's distance from one of its cameras.
- `itersPerFrame` 150, measured against 300: the doubled steps gained
  only at the training cameras, held-out quality flat within 0.4 dB.
  It counts only in a computer's sharper version (`sharper-settings.ts`).
- `minIterations` and `maxIterations`, both `FIRST_STEPS` (3000): the first
  version of a stretch, something to look at soon. Provisional; a first version
  too soft to judge the place by would raise it.
- Measured trainer choices outside this block, for the training step that
  reads it: camera pose optimisation off, blur gate off.
- `targetMemoryBytes` 700e6 bytes (decimal, not 700 MiB) and
  `bytesPerPixel` 12: the photo memory target before the adapter's own
  limits (`training-budget.ts`). Both are Splat.js's own numbers, read
  from its pinned source (`src/io/frames.js`): it shrinks its photos so
  that `frames * width * height * 12` (three float32 channels) stays under
  `TARGET_BUDGET_BYTES = 700e6`, caps the long side at 1600 px and never
  shrinks it under 320 px. Planning with the same budget makes "native
  size" here mean native size there. Its real photo buffer is smaller (4
  bytes a pixel, checked against `maxStorageBufferBindingSize`), so the
  12 is the trainer's planning rule, not its allocation.
- `gpuBytesPerPixel` 4: what that real buffer holds a photo pixel in
  (Splat.js packs its training photos as RGBA8, `src/gs/trainer.js` at
  the pinned commit). The card's limits are converted with it into the
  budget's 12-byte count (`training-budget.ts`): half a 128 MiB binding
  is a 192 MiB budget, not 64 MiB. Not a tuning value but a fact of the
  pinned library; a Splat.js that stored float targets (16 bytes) would
  change it, and with it how many photos a small card takes.
- `minShortSidePx` 128 (64 / 128 / 256): the smallest photo side a window
  may be scaled to; when all do not fit even so, fewer are taken. The GPU trainer
  counts the larger of it and Splat.js's own floor (`SPLAT_JS_MIN_TRAIN_DIM`,
  320 px on the longer side), which is 240 px short for 4:3 photos, 180 px
  for 16:9 and 128 px at 2.5:1. So at 128 it is inert for camera photos
  and binds only for photos wider than 2.5:1; 64 changes nothing either,
  and of the range only 256 changes how many photos a small card takes (4:3 and
  wider). Lowering it cannot make more photos fit, since the library will
  not shrink below its floor; unusable splats near the floor would raise
  it, which is what the knob is for.
- `etaMinIterations` 200: steps measured before a time estimate shows.

The GPU trainer's values below are provisional: they are set from the
synthetic scene's acceptance run and await field recordings.

- `depthMaxDtMs` 200: a depth sample seeds a photo only when it was taken
  within this time of the photo. Larger pulls readings from a moved
  camera; smaller loses readings on a slow recorder.
- `seedVoxelM` 0.05: depth seeds sharing a 5 cm cube merge into one.
- `shellDistanceM` 40, `shellGridPx` 48, `shellEveryPhoto` 4,
  `shellVoxelM` 1: a background shell of one point per 48 px square at
  40 m, on every 4th training photo, merged per 1 m cube; it gives sky
  and far facades a start. The shell crop keeps `keepFraction` of
  `shellDistanceM` around the training cameras.
- `deadlineS` 1200: the longest a first try may train (a retry gets
  `timeScale` times it); the run then ends as `deadline`.
- `prepareCapS` 600 (considered 300 / 600 / 900, not measured): the
  longest loading the trainer library and preparing the graphics card
  (photo upload, seeding) may take together, one deadline from the
  worker's start, before the stretch fails in words (two caps one after
  the other would leave the print stuck for twice it); a retry gets `timeScale` times it.
  It grows with the photos: 300 s, picked for 100 of them, may cut off a slow
  integrated card that gets 300; 900 s leaves a stuck picture up for a quarter
  of an hour. A measured upload time over 600 s on a real card would raise it.
- `goodHeldOutDb` 20, `weakHeldOutDb` 16: the judge's held-out sharpness
  for good and weak; below weak is poor. Provisional, and laxer than the
  stricter bars the trainer aims for (good at 21 dB held out and 27 dB at the camera with
  SSIM 0.70; not good under 19 dB held out or 25 dB at the camera): this
  judge reads held-out sharpness only. A judge measured against people's
  ratings replaces both.

## What a phone changes

All provisional, picked for the first trials on a phone; none is measured
on a recording. Everything not named here is the computer's value, so the
two results can be compared.

- `minIterations` and `maxIterations` both `steps` (3000; 500 to 30000 in
  the address): every stretch trains the same steps, whatever its number
  of photos. A current phone was measured at about 12 steps a second
  (250,000 splats, photos of 411 x 960) after four minutes.
- `maxSplats` `splats` (250,000; 50,000 to 400,000). **At 3000 steps it only
  caps the splats a stretch starts with; none are added.** Splat.js adds
  splats only from step 2500 on and before three quarters of the planned
  steps (`src/gs/trainer.js` at the pinned commit), and three quarters of
  3000 is 2250. Growth starts above about 3334 planned steps, a little later
  when its steps run in large batches (up to about 3420). The log's line at
  the end of a stretch gives the splats at the start and at the end.
- `lowMem` true: Splat.js lets go of its copies of the photos once the
  graphics card has them (`window-run.ts.md`). A computer keeps them.
- `prepareCapS` 1800, not measured on a phone: up to 100 photos took 18 to
  39 s to prepare on a laptop, 300 may take three times that, and a phone may
  be ten times slower (assumed), so up to 1170 s. A phone that needs longer
  would raise it; a stuck picture standing for half an hour would lower it.
- `targetMemoryBytes` `photomb` (400e6; 100e6 to 700e6): a phone's graphics
  card shares its memory with everything else. A lost card or a tab that
  dies would lower it, blurry photos in the splat raise it.
- `windowM` `metres` (`PIECE_M`, as on a computer; 10 to twice that, so that a
  longer piece can be tried).
- `maxFrames` `photos` (300, as on a computer; 40 to 300).
- `deadlineS` one second per 3 steps, at least 1200: 3000 steps keep 1200 s,
  30,000 get 10,000 s. A phone slower than 3 steps a second at more than
  3600 steps (2.5 at 3000) runs out of time.
- `photoMemoryShare` 0.5 only on a try with less memory (`sharper-settings.ts`): of
  what the target and the card allow together.
- `photos` and `photomb` pull against each other: `photos=300` with
  `photomb=100` leaves about 27,800 pixels a photo, under the 320 px
  Splat.js never goes below (76,800 pixels at 4:3), so
  fewer photos are taken: at `photomb=100` a stretch holds about 108 of 4:3,
  held-out ones included, or 190 of a tall phone screen's shape. At the
  default 400 MB, 300 photos of 4:3 train at about 385 x 289.
- Left at the library's own values, as the speed on a phone was measured
  with them: `fenceRing` (4) and `gpuChunkMs` (400), how much work it hands
  the graphics card at once. They are the next thing to try when the page
  reacts badly while it trains.

## Invariants & assumptions

- Nothing reads the defaults implicitly: each consumer validates the
  settings it is given and throws a RangeError for values that cannot
  hold.

## Examples

```ts
const plan = planWindows(captures, { ...TRAINER_DEFAULTS, windowM: 15 });
```

## Tests

`trainer-defaults.test.ts`: the phone's settings differ from the computer's
in the named values only, the same steps for any number of photos, the time
limit at 3000, 3600, 3601 and 30,000 steps, the reach into the neighbour at
several lengths, 300 photos made smaller to fit, the preparation's limit and the
saved memory, the address's values carried,
and the computer's values. The consumers' property tests draw the
settings over the swept ranges above.
