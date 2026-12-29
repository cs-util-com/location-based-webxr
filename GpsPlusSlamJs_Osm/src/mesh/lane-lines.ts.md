# `lane-lines.ts`

## Purpose

Dashed lines between the lanes of larger roads, and stop lines at traffic lights.

## Public API

- `addLaneLines(out, features, options) -> { dashes, stops }`. `options` are those
  of `buildRoads`, `box`, `roadLiftM` and `line` (the colour).
- `lanesOf(tags) -> { count, forward } | undefined`: undefined where the map does not
  make the lanes certain.
- `freeStretches(lengthM, cleared)`: what is left of a line between cleared parts.

## Invariants & assumptions

- **Only certain lanes:** `lanes` on motorway to tertiary, or two on a one-way
  motorway or trunk road. `lane_markings=no` gets none.
- **No line across a junction:** a node where more than two arms of streets meet.
  Driveways and paths end no line.
- **Stop lines on one-way roads only.** On a two-way road the side to stop on hangs
  on the country, which is not known here.
- Lanes are taken as equally wide, and a road's width is that of its ribbon.
- Lines are seen up to 160 m.

## Tests

`lane-lines.test.ts`: certain lanes, free stretches, dashes, junctions, stop lines,
the mark that they lie on a road.
