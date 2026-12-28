# walk-window-settings.ts

## Purpose

What cuts a walk into pieces, and the values every app uses. One place,
because two apps with different values would cut different pieces, and the
positions one of them calculated would fit none of the other's.

## Public API

- `WalkWindowSettings`: what `planWindows` (`walk-windows.ts`) reads. A test
  or a sweep passes its own.
- `WALK_WINDOW_DEFAULTS`: the values below, frozen.
- `PIECE_M`: the length of a piece (m), the only place it is written.
- `PIECE_REACH_M`: how far a piece reaches into its neighbours (m).

## The values, their swept range, and what would move them

`windowM` is measured; every other value is provisional.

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
- `overlapFraction` `PIECE_REACH_M` (7.5 m) of `windowM`: how far into its neighbours a window
  trains, as a fraction. The reach is a length on the ground and stays the
  same whatever the length of a window. Visible seams
  would raise it; memory pressure would lower it.

## Invariants & assumptions

- Plain values, nothing is checked here: `planWindows` refuses settings that
  cannot hold.
- **A changed value changes the pieces or their held-out photos,** so photo
  positions stored before no longer fit
  ([photo-positions-file.ts.md](photo-positions-file.ts.md) says when a stored
  piece fits) and are calculated again.

## Examples

```ts
const plan = planWindows(captures, { ...WALK_WINDOW_DEFAULTS, windowM: 15 });
```

## Tests

`walk-windows.test.ts` and its property test run on these values and over the
swept ranges; `walk-window-settings.test.ts` pins the values.
