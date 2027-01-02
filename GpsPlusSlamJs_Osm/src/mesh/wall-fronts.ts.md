# wall-fronts.ts

## Purpose

The fronts of the buildings: which walls stand free, which look at a street,
where a neighbour covers them. Windows, doors, balconies and everything else
that is put on a wall start here.

## Public API

- `wallFronts({ known, drawn, features, frame }) -> WallFront[]` - every front of
  the `drawn` volumes whose building has windows
  ([`front-rules.ts`](front-rules.ts.md)). `known` also holds the volumes that
  are not drawn: they still hide a neighbour's wall. No error modes.
- `WallFront` - its building and choice, flat `pieces`, `normal`, `topM` and
  `footM`, `street`, `main` (where a door belongs), `end`, `curved`, `covers`.
- `freeOnFloor(front, lowM, highM) -> [from, to]` - the longest stretch
  nothing covers between two heights.
- `isHiddenAlike(covers, a, b)` - whether the same covers hide both floors.
- `holdsFloors(heightM, levels)` - whether a height can hold that many floors.

Lengths are metres from the front's start, seen from outside from left to right.

## Rules

- **Walls are found in the finished meshes,** as the four vertices `addWalls`
  writes. A build without windows is byte for byte what it was.
- **One front per straight run:** walls that turn less than 20 degrees; those in
  one plane (2 cm) are one piece. `curved` from 4 pieces and 35 degrees on.
- **Covered:** another building within 0.8 m hides a wall up to any height,
  unless this one is more than 12 m higher, then up to the neighbour's top. A
  part of the same building hides only what it stands against.
- **Two walls in one plane** (a tower and its base, both mapped from the ground):
  the higher one has the windows, then the longer one; the other has none there.
- **Street side:** the nearest road ahead within 30 m. A footpath, a track or a
  driveway counts as 9 m further away. All fronts within 6 m of the nearest are
  `street`; the longest of them is `main`. Without a road the longest free front
  is both.
- **End:** less than 55 % of the longest front and less than 14 m, in a plan of
  at most 6 fronts, and not `main`.
- The top is the eave; the foot is where the lowest whole floor starts, not where
  the wall meets the ground on a slope.

## Invariants

- `pieces` follow each other from 0 to `lengthM`.
- At most one front of a volume is `main`.

## Tests

`wall-fronts.test.ts`: shared and fire walls, parts, two parts in one plane, kinks, round towers, the
street side, posts, ends.
