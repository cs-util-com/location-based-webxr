# photo-poses-piece.ts

## Purpose

The calculation of one piece of a walk, one way for every app: which photos it
takes and in which order, the most pixels a phone holds, the time limit, and how
far it is. An app that sent other photos, or another order, would get positions
that do not fit the ones another app calculated for the same piece.

## Public API

- `pieceFrames(window) -> { frame, train }[]`: the photos of a window of
  `planWindows` (`walk-windows.ts`): those it trains on and those held out, in walk
  order, each once. `frame` is the index in the walk's captures. A frame in both
  lists counts as trained on.
- `calculatePiece(piece, deps, hooks) -> Promise<PieceResult>`. **Never rejects.**
  - `piece`: `shots` (recorded pose and `train`, in the order of `pieceFrames`),
    `photos` (the files, one per shot) and `projection` (16 numbers).
  - `deps.spawn`: starts the pose worker. Called at most once.
  - `deps.photoSize(photo)`: the size of a photo as a file; the solved lens counts
    in its pixels. Asked of the first photo only: the worker refuses photos of
    different sizes.
  - `deps.maxPixels`: the most pixels of all photos together; no cap without.
  - `hooks.signal`: a stop ends the worker at once and answers not used.
  - `hooks.onFraction`: 0 to 1, never less than before.
  - `{ used: true, photos, lens, report, photoSize }`: the corrected poses, in the
    order of the shots, with the lens they belong to.
  - `{ used: false, why, report }`: the recorded positions stay. `why` is for a log.
- `HANDHELD_PIXELS`: 250 million, `maxPixels` on a phone. The worker holds a byte
  for each pixel until it ends; 300 photos of 432 x 960 are 124 million. Not
  measured on a phone.

## Invariants & assumptions

- The worker has ended before the promise resolves, so its memory is free for what
  follows.
- The time limit is `photoPosesLimitMs` of the number of photos.
- The parts of the bar (`PART_SPAN`) are guesses at each part's share of the time.
- The calculation is not imported here, only in the worker entry
  (`photo-poses-worker.ts`).

## Example

```ts
const shots = pieceFrames(window).flatMap(({ frame, train }) => {
  const pose = captures[frame];
  return pose === undefined ? [] : [{ pose, train }];
});
const result = await calculatePiece(
  { shots, photos, projection },
  { spawn, photoSize, maxPixels: HANDHELD_PIXELS },
  { signal, onFraction: show }
);
```

## Tests

- `photo-poses-piece.test.ts`: the order and the parts of the photos, the job that
  reaches the worker, the cap at and past its value, the bar, a stop, and the ways
  to "not used".
- The Tour Viewer's `line-up.test.ts` runs it inside a whole training.
