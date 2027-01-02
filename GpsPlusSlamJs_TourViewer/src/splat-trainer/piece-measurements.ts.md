# piece-measurements.ts

## Purpose

The lines measured in one piece of a walk, where the piece's splat shows what was
measured. Pure.

## Public API

- `pieceMeasurements(ask) -> readonly SplatMeasurement[]` - in raw WebXR, the frame
  of the splat. Empty where nothing was measured in the piece.
  - `actions`: all actions of the recording (`SplatInputs.measuredActions`).
  - `captures`: its photos with their times; `windows`: every piece of the walk, whose
    `core` are indices into them; `index`: the piece asked for, from 0.
  - `recorded`: the piece's photos where they were recorded; `trained`: where the splat is
    trained on them, or null for the recorded places.

## Invariants & assumptions

- **A line moves like the photos.** A splat is trained on corrected camera
  positions, so each ray of a measurement is moved before its point is worked out from
  the rays. What takes the recorded place of a photo to its corrected one is a rigid
  move; a ray gets that of the photo before and the one after it, each by how near it is
  in time. Before the first and after the last photo it gets that one's alone.
  - On a made-up walk of 40 m whose tracking error grows to 20 cm and 2 degrees, the ends of a line
    move by 0.61 and 0.71 m and then lie within 0.2 mm of their true places, with a photo every
    1, 3 or 8 s. Aimed up to 4 s after the last photo they stay within 15 cm.
  - The error is large beside the 20 cm because a turn about the start of the walk moves what
    is 30 m away by 1 m.
- Lengths are those of the moved rays. They can differ a little from what the Recorder
  showed.
- **One line is in one piece:** the one whose own photos are nearest in time to most of
  its points, the earlier of two with as many. Time and not place, because a walk that comes back to
  a spot has another error there. Nothing is shown twice, and nothing is left out while all
  pieces are made.
- Photos without a time say nothing about when: nothing is moved, and all lines are in the
  first piece.
- A recording with a relocalization, a tracking restart or a loop closure is refused by
  `recording-reader.ts`. So the framework never carries a point over into another
  tracking frame here, and its result is in the frame of the photos.
- It does not throw for a recording the reader accepted.

## Example

```ts
const measurements = pieceMeasurements({
  ...{ actions: inputs.measuredActions, captures: inputs.captures },
  windows: pieces.map((p) => p.window),
  ...{ index: 0, recorded: job.photos, trained: null },
});
```

## Tests

`piece-measurements.test.ts`: the made-up walk with a known error, photos that did not
move, which piece, photos without a time. Through the page: `src/splat-live/live-run.test.ts`
and `live-walk.test.ts`.
