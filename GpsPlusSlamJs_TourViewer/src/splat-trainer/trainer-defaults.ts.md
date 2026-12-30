# trainer-defaults.ts

## Purpose

The splat trainer's tuning values in one constants block, so a sweep
that settles them changes one file. What cuts the walk into pieces comes from
the framework (`ar/walk-window-settings`), whose sidecar says what those
values rest on: other apps must cut the same pieces. `itersPerFrame` is
measured; every other value is PROVISIONAL until the sweep that measures
it has run.

## Public API

- `TrainerSettings` - the framework's `WalkWindowSettings`, read by the window
  plan, and the tuning read by ownership (`splat-ownership.ts`) and the budgets
  (`training-budget.ts`). Every function takes it as a parameter, so a
  test or a sweep passes its own values without touching the defaults.
- `TRAINER_DEFAULTS` - `WALK_WINDOW_DEFAULTS` and the values below, frozen.
- `PhoneValues`, `PHONE_VALUES` - the five values the phone's address may
  set (`trainer-choice.ts`) and what they are without it, frozen.
- `LIBRARY_MAX_SPLATS` - 600,000, the most splats where nobody sets a limit.
- `phoneSettings(values) -> TrainerSettings` - `TRAINER_DEFAULTS` with what
  a phone changes, below. The values are trusted: `trainer-choice.ts`
  checks them.

## The values, their swept range, and what would move them

- `maxSplats` absent: at most `LIBRARY_MAX_SPLATS` (600,000), as in Splat.js
  (`src/gs/trainer.js`).
- `ownRangeM` 40 (20 / 40 / 80): a camera claims the splats it sees within
  this range first.
- `keepFraction` 0.8 (0.5 / 0.8 / 1.0): a window keeps splats within this
  fraction of the background shell's distance from one of its cameras.
- `itersPerFrame` 150, measured against 300: the doubled steps gained
  only at the training cameras, held-out quality flat within 0.4 dB.
  It counts only where `minIterations` and `maxIterations` leave room.
- `minIterations` and `maxIterations`, both 3000. The live page plans a longer run
  and sets both (`../splat-live/run-plan.ts`).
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
- `etaMinIterations` 200, `deadlineS`, `prepareCapS` and `lowMem` go into the job and
  bind nothing: the live page's trainer has no time limit and tells the time by its
  own measure. They stay because a run stored in the browser has to have them
  (`../splat-live/kept-run-format.ts`): a page of before, open in another tab, would
  take a run without them for a damaged one.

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

- `minIterations` and `maxIterations` both `steps` (500 to 30000 in
  the address): every stretch trains the same steps, whatever its number
  of photos. A current phone was measured at about 12 steps a second
  (250,000 splats, photos of 411 x 960) after four minutes.
- `maxSplats` `splats` (250,000; 50,000 to 400,000).
- `targetMemoryBytes` `photomb` (400e6; 100e6 to 700e6): a phone's graphics
  card shares its memory with everything else. A lost card or a tab that
  dies would lower it, blurry photos in the splat raise it.
- `windowM` `metres` (`PIECE_M`, as on a computer; 10 to twice that, so that a
  longer piece can be tried).
- `maxFrames` `photos` (300, as on a computer; 40 to 300).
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
in the named values only, the same steps for any number of photos, the reach into the neighbour at
several lengths, 300 photos made smaller to fit, the values that only a stored run
needs, the address's values carried,
and the computer's values. The consumers' property tests draw the
settings over the swept ranges above.
