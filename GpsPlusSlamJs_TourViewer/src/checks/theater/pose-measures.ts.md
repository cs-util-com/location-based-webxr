# pose-measures.ts

## Purpose

Reads out of a series of head poses how many different ones arrive a second and whether that is enough, and when a swung phone was stopped, from its poses and from its acceleration.

## Public API

- `PoseSample { t, pose | null }`, `AccelerationSample { t, x, y, z }`.
- `measurePoseRate(samples, fromMs, toMs) -> PoseRate` - frames, lost frames, repeated poses, and the intervals between frames and between distinct poses (tracked, and different from the one before), the longest wait for a frame and for a pose with the waits at both ends of that time, and `turn`: peak and 95th percentile of the turning speed, and size (half the swing) and pace of the usual nod.
- `judgePoseRate(rate, neededHz)` - `lost` (over 5 % of the frames without a pose, or 250 ms without a new one, also when none ever changed), `paused` (that gap, but without any frame either), else `pass` (95 of 100 poses in time), `degrade` (at least half), `fail` or `no-data`.
- `findSwingStop(samples)`, `findAccelerationHit(samples) -> { t, resolutionMs, strength } | null` - `strength` is the swing's speed, m/s, or the hit's jump, m/s2.

## Invariants & assumptions

- Times are ms on the page's clock.
- Lost tracking widens an interval, it is never left out. The 95th percentile hides one long gap, so the longest wait is judged by itself, the ones before the first and after the last pose included: 250 ms is a whole nod at four a second. 5 % is what the percentile already allows to be late.
- A nod is read from the pitch, between turning points at least 4 degrees apart. The speeds are means over one pose interval, so at 30 poses a second a 4 Hz nod reads about 3 % low.
- 0.5 ms of slack for rounded frame times, so a 60 Hz phone passes a 60 Hz rule.
- The stop is the sharpest loss of speed, at least half of it and from at least 0.3 m/s. A phone that then stands perfectly still sends no further distinct pose; that counts as standing still. Samples that end in the swing give no stop.
- A hit rings, so the first jump of at least half the largest one within 50 ms before it counts, not the largest.

## Tests

- `pose-measures.test.ts` - rates with repeated and lost poses, waits at both ends, the nods' speed, size and pace, the outcome at each limit, stops at several phases of the sampling, a drift, a ringing hit.
