# `life-track.ts`

## Purpose

Where something on a path is at a second of the clock.

## Public API

- `lifeTrack(path)`: the path with its lengths, a sphere round it, and its legs from stop to stop.
- `metresAfter(track, seconds)`: how far along it is after that time. It waits 14 s at each stop.
- `onTrack(track, metres, out)`, `besideTrack(pose, rightM)`, `lifePose()`.
- `forTravellers(track, seconds, { share?, turns }, each)`: all who are on the path. `turns`: back at the end, else gone there.

## Invariants & assumptions

- The clock alone says it: nothing is stored from frame to frame, so nothing drifts.
- With a smaller `share` the others stay where they are.
- A path needs two points; that is not checked.

## Tests

`life-track.test.ts` (headings, stops, numbers, turning) and `life-track.property.test.ts` (no jump, never off the path).
