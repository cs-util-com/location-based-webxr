# pose-measures.ts

## Purpose

Reads out of a series of head poses how many different ones arrive a second and whether that is enough, and when a swung phone was stopped, from its poses and from its acceleration.

## Public API

- `PoseSample { t, pose | null }`, `AccelerationSample { t, x, y, z }`.
- `measurePoseRate(samples) -> PoseRate` - frames, lost frames, repeated poses, and the intervals between frames and between distinct poses (tracked, and different from the one before).
- `judgePoseRate(intervals, neededHz)` - `pass` (95 of 100 poses in time), `degrade` (at least half), `fail` or `no-data`.
- `findSwingStop(samples)`, `findAccelerationHit(samples) -> { t, resolutionMs } | null`.

## Invariants & assumptions

- Times are ms on the page's clock.
- Lost tracking widens an interval, it is never left out.
- 0.5 ms of slack for rounded frame times, so a 60 Hz phone passes a 60 Hz rule.
- The stop is the sharpest loss of speed, at least half of it and from at least 0.3 m/s. A phone that then stands perfectly still sends no further distinct pose; that counts as standing still. Samples that end in the swing give no stop.
- A hit rings, so the first jump of at least half the largest one within 50 ms before it counts, not the largest.

## Tests

- `pose-measures.test.ts` - rates with repeated and lost poses, the outcome at each limit, stops at several phases of the sampling, a drift, a ringing hit.
