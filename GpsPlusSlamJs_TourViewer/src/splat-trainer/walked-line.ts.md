# walked-line.ts

## Purpose

The walked line of a recording: where its camera went and which way it
looked. A splat looks right only from near the places it was recorded from,
so the saved file says where they are.

## Public API

- `walkedLine(captures, jumpSpeedMPerS) -> WalkedLine` - one list of points
  per unbroken piece of the walk (`WalkedLine` is in
  `src/splat-view/splat-package-format.ts`). `captures` are the recording's
  photos in time order, as `readSplatInputs` gives them;
  `jumpSpeedMPerS` is the planner's setting. No photos give an empty line.
  Throws a `RangeError` for a jump speed that is not positive
  (`jumpSegments`).

## Invariants & assumptions

- **Every point is a photo**, nothing is interpolated: the first and the
  last photo of each piece, and between them the next one once a metre
  was walked. Where photos are further apart than that, so are the points.
- **The frame is the recording's own**, the raw camera poses: metres, y up.
  The trainer gets the same poses and the crop moves nothing, so it is also
  the frame of the saved splats. `save-package.test.ts` holds this up to the
  trainer library, which it replaces.
- **A jump ends a piece** (`jumpSegments`, the planner's own detector). One
  photo between two jumps is a piece of one point.
- **`atM` counts as the stretches' `fromM` and `toM` do**
  (`walkedDistances`), the step of a jump included, so `atM` leaps between
  two pieces.
- `position` and `atM` are rounded to a centimetre and `look` to a
  hundredth, so `look` has a length of 1 only to about a hundredth.
- A rotation that is not of length 1 is brought to it first: the recording
  reader does not check that, and a reader of the file calls a line with
  other lengths of `look` damaged. One of length 0 counts as no turn.
- Stretches that failed or were left out are on the line like all others.
- About 65 bytes per point as JSON: 6.6 kB for a made-up walk of 100 m.
- One point per metre is one pick: a finer line makes a larger file, a
  coarser one cuts the corners.

## Example

```ts
const line = walkedLine(inputs.captures, TRAINER_DEFAULTS.jumpSpeedMPerS);
line[0]?.[0]; // { atM: 0, position: [0, 1.5, 0], look: [0, 0, -1] }
```

## Tests

`walked-line.test.ts`: the points of made-up walks, a jump, one photo, none,
several in one place, the direction, rotations of other lengths, and a property over random walks.
`save-package.test.ts`: the line against the splats of the saved file.
