# synthetic-head-motion.ts

## Purpose

Head motions generated in code (walking, looking around, fast nods, leaning, hopping a small character along), so that tests and measurements need no recording of a person.

## Public API

- `HEAD_MOTIONS`, `HeadMotion` - the five motions.
- `HeadMotionParams`, `DEFAULT_HEAD_MOTION` - what a sweep changes: half the swing of a nod (15 degrees) and how long a hop's landing takes (40 ms).
- `headPoseAt(motion, t, params?) -> Pose` - the pose `t` seconds in.
- `sampleHeadMotion(motion, { rateHz, durationS, startS?, params? }) -> HeadTrack` - evenly spaced samples, both ends included. Throws a `RangeError` for a rate or a duration that is not finite and positive.

## Invariants & assumptions

- Every motion is a function of time alone: it can be sampled at any rate and phase.
- Seconds and metres; rotations are unit quaternions `[x, y, z, w]`.
- Nods run from 2 to 4 Hz and back within 6 s, the phone 12 cm from the neck; at 15 degrees they peak at 377 degrees a second.
- A hop is 10 cm high and 20 cm long in 0.35 s. With `landingMs: 0` it stops dead, which no hand does.

## Tests

- `synthetic-head-motion.test.ts` - even sampling, the refused options, the nod rate, the landing.
- `synthetic-head-motion.property.test.ts` - a finite position and a unit quaternion at any time.
