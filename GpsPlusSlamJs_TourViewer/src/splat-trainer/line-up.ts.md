# line-up.ts

## Purpose

Lines up a stretch's photos before its sharper version trains: corrected camera
positions and the lens from the pose worker, turned into the job to train. It is an
extra on top of a training that works without it, so whatever goes wrong here ends in
the recorded positions and a reason for the log.

## Public API

- `createLineUp({ spawn, photoSize, maxPixels? }) -> LineUp`
  - `spawn`: starts the pose worker (`photo-poses-spawn.ts` in the page).
  - `photoSize(photo)`: the size of a photo as a file; the solved lens counts in its
    pixels. Asked of the first photo only: the pose worker refuses photos of
    different sizes.
  - `maxPixels`: the most pixels of all photos together. `HANDHELD_PIXELS` on a phone
    (250 million, not measured there): the pose worker holds a byte for each until it
    ends.
- `LineUp` - `({ job, photos, projection }, { signal, onFraction }) ->
Promise<{ corrected?, said }>`. **Never rejects.**
  - `corrected`: `{ job, bend }` for the training worker (`TrainMessage.corrected`);
    absent when the recorded positions stay.
  - `said`: whether and why not, the photos, the worker's report and the lens, for the
    log (`LinedUpNote` without the time).
  - `onFraction` hears how far it is, 0 to 1, never less than before.
- `lineUpLimitMs(photos)` - the time limit: 3 minutes, or 3 s for each photo when that
  is more. Picked, not measured on a phone.

## When the recorded positions stay

- The pose worker's own reasons: too few points in common, no movement, neighbours
  moved too far, points that fit no better than before, photos too large.
- An error in it, one that does not start, the time limit, more than `maxPixels`.
- Its code did not arrive within 30 s (`gpu-trainer.ts`).
- A lens the photos cannot be freed from, an answer that is not one, or no held-out
  photo left with a place of its own (`corrected-job.ts`).
- Later, in the training worker: a trainer library that keeps its photos in another
  form (`worker-train.ts.md`).

## Invariants and assumptions

- **The pose worker has ended before the promise resolves,** so its memory and the
  training's never add up. A stop ends it at once; the answer is then thrown away by
  the caller.
- Photos are numbered by their place in the job: the worker needs their order only.
- The parts of the bar (`PART_SPAN`) are guesses at each part's share of the time.
- This module brings in the library's main entry, so it is imported at run time only,
  and only once a sharper version asks for it. `gpu-trainer.ts` knows its types alone.

## Tests

`line-up.test.ts`, through `createGpuTrainer` with both workers faked: the job of a
first version unchanged and nothing loaded; a planted move reaching the training
worker after the pose worker ended; the counts for the log; the bar; a stop; the
photos of a second try; every way of "not used" training the recorded job with its
reason; the time limit.
