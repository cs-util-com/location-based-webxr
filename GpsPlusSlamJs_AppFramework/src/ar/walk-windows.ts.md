# walk-windows.ts

## Purpose

Cuts a recorded walk into the units that are calculated and trained one at a
time, by one rule for every app: segments between tracking jumps, hold-outs for evaluation chosen
over the whole walk, and windows along each segment that overlap a little
at their seams. Pure functions over frame indices.

## Public API

- `WalkFrame` - `{ position, capturedAt }`; `WalkCapture`
  (`walk-captures.ts`) satisfies it.
- `jumpSegments(frames, jumpSpeedMPerS) -> number[][]` - runs of
  consecutive frame indices. A step between two timed frames faster than
  the jump speed starts a new run; a step with movement and no time
  passing (or time going back) is an infinite speed; a step with an
  untimed frame on either side never cuts. RangeError for a non-positive
  or non-finite speed.
- `holdoutIndices(count, every) -> Set<number>` -
  `i % every === floor(every / 2)`: the middle of every block, never the
  first frame. RangeError for `every` below 2 or not an integer.
- `planWindows(frames, settings) -> WalkPlan` - `{ segments, holdouts,
along, windows }`. `along[i]` is frame `i`'s distance along its
  segment's walk from the segment's first frame (m); ownership decides a
  revisit by it (the Tour Viewer's `splat-ownership.ts`). Each `WalkWindow`:
  - `segment` - its segment's index;
  - `core` - its frames, hold-outs included; the cores partition the
    walk, except the frames of a segment with no training frame at all
    (a segment of hold-outs alone), which get no window;
  - `train` - its core's non-hold-outs plus its segment's non-hold-outs
    within `overlapFraction * windowM` along the walk of the core's first
    and last frame, at most `maxFrames` of them (below);
  - `leftOut` - how many training frames the thinning left out; absent when
    none;
  - `holdouts` - its core's hold-outs, topped up while fewer than
    `minHoldouts` with the segment's other hold-outs nearest the core
    along the walk (from either side; on a tie the earlier frame), so a
    window is scored where it trained, not at the far end of a
    neighbour;
  - `tooFewHoldouts`, `tooFewFrames` - the shortfalls a caller shows.
- `pieceFrames(window) -> { frame, train }[]` - the photos of a window as every
  app calculates and trains them: those it trains on and those held out, in walk
  order, each once. `frame` is the index in the walk's captures. A frame in both
  lists counts as trained on.

## Invariants & assumptions

- **One window mode: by distance along the walk, in walk order** (time
  mode, the measured choice). The open alternative is a mode by place,
  where a revisited spot is trained by one window from every pass: it
  scored about +1 dB at a revisited place, at three times the frames and
  time, so it is recorded here and not built.
  Frames are binned by their distance along the segment in bins of
  `windowM`; a group with fewer than `minFrames` training frames absorbs
  the bins after it until it reaches `minFrames`, and a short last group
  joins the one before it. A core under `minFrames` exists only for a
  segment that short as a whole (`tooFewFrames`).
- **A dense window is thinned, never cut:** the windows are the ones a plan
  without `maxFrames` makes, with the same cores and hold-outs, and a window with
  more than `maxFrames` training frames, overlap included, trains on
  `maxFrames` of them spread evenly in walking order (`evenlySpaced`: the
  first and last kept, so both seams keep their photos). The hold-outs are
  chosen before that, so none is trained on; they are not thinned here; where they
  and the training photos do not fit the card, the Tour Viewer's `gpu-trainer.ts` takes fewer of
  both. The spread is by place in the
  list, not by metres: where the walker stood still, more photos stay.
- **Hold-outs are global.** Chosen over the whole walk before any cut, so
  no hold-out is in any training set, overlap included, and a frame's
  role never depends on the window length.
- **No window crosses a segment**: cores, overlap and borrowed hold-outs
  all stay in the window's segment. The two sides of a jump are in
  different frames of reference.
- **A window always has something to train.** A core with no training
  frame is dropped (only a segment of hold-outs alone, such as one frame
  between two jumps, makes one); the budgets could not size it and the
  trainer could not run it.
- Distances are straight steps between consecutive frames of a segment
  (`distance` and `requirePositive` come from `utils/spacing.ts`).
- Defensive: settings are validated (RangeError); frames are trusted to
  carry finite positions (`selectWalkCaptures` refuses any other).

- **No import that runs, but `utils/spacing.ts`:** the Tour Viewer's training
  worker loads this module, and the library must not come along.

## Examples

```ts
const plan = planWindows(captures, WALK_WINDOW_DEFAULTS);
for (const w of plan.windows) train(w.train, w.holdouts);
```

## Tests

- `walk-windows.test.ts` - jump cuts (fast step, zero time, untimed), the
  hold-out rule, window cutting, the overlap's frames, merging a short
  tail, hold-out borrowing nearest-first and its
  shortfall, the distance along the walk, a window with nothing to train
  dropped, no window across a jump, settings rejected; a dense walk thinned
  (as many stretches as a sparse one, evenly spread, hold-outs untouched,
  nothing changed for a walk that is not dense); the order and the parts of a
  piece's photos.
- The Tour Viewer's `splat-trainer.worker.test.ts` holds that the training worker
  loads nothing of the library.
- `walk-windows.property.test.ts` - over random walks (turns, jumps,
  untimed frames) and settings over the swept ranges: every frame of a
  segment with something to train in exactly one core, and every window
  with a training frame; the distance along the walk exact; no hold-out
  trained on; everything inside one
  segment; core training counts above the minimum; hold-out borrowing
  exact; thinning changing nothing but the training frames.
