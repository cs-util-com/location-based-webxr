# pose-rate-sweep.ts

## Purpose

How many poses a second a recorded head motion needs. Each synthetic motion is sampled at a lower rate, played back as a recording would be (positions on a straight line, orientations on a slerp) and compared with a 120 Hz original.

## Public API

- `SWEPT_RATES_HZ` (15, 20, 25, 30, 60) and `POSE_BOUNDS` (0.5 cm and 1 degree, 1 cm and 2 degrees, 2 cm and 4 degrees).
- `interpolatePose(track, t) -> Pose | null` - `null` outside the track.
- `worstError(original, track)`, `errorAtRate(motion, rateHz, params?) -> PoseError`.
- `neededRateHz(motion, bound, params?)`, `neededRateForAll(bound, params?) -> number | null` - the lowest swept rate within the bound; `null` when none is.

## Invariants & assumptions

- The error is the worst one over 6 s and four starts of the sampling grid.
- Result at the default parameters: 60, 25 and 20 poses a second for the three bounds. The middle bound decides, the outer two show how much the answer moves.
- Fast nods decide it: at 25 a second they are off by up to 0.38 cm and 1.84 degrees. Walking, looking and leaning need 15.
- Sensitivity at the middle bound: 20 a second for nods of 10 degrees, 30 for 20 degrees. A landing of 40 or of 80 ms gives the same answer; only a dead stop (0 ms) asks for 60.

## Tests

- `pose-rate-sweep.test.ts` - interpolation, the result per motion and bound, the sensitivity, and no error of a track against itself.
