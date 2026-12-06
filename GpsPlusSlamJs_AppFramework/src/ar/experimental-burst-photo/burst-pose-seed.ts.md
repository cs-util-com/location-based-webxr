# burst-pose-seed.ts (EXPERIMENTAL)

## Purpose

Part of the experimental burst photo merge. Turns two camera poses of a
WebXR burst (the viewer pose of each frame) into the 2D transform between
the frames, as the seed for image registration. Without the seed a shift
larger than half the correlation window wraps around and is lost.

## Public API

- `transformFromPoses(...)` with the arguments `refPose`, `framePose`,
  `intrinsics`, `width`, `height` and `sceneDepthM` returns a
  `BurstTransform` or `null`. It casts the frame's centre and a
  point a quarter width to its right to a plane at `sceneDepthM`, moves them
  into the reference camera and projects them (`projectViewPoint` of
  `qr/qr-pose.ts`). The centre gives the translation, the direction to the
  second point the roll.
- Returns `null` for a non-finite input, a depth or focal length not above
  zero, a zero quaternion, or a point behind the reference camera.

## Invariants & assumptions

- Poses are camera-to-world with the WebXR view convention (camera looks
  down -Z, y up); intrinsics come from `intrinsicsFromProjection` for the
  same image size.
- One depth for the whole scene: correct for pure rotation (any depth) and
  for a far scene; translation of the phone in front of a near scene leaves
  parallax the image stage must absorb.
- Quaternion rotation in float64 locally: gl-matrix float32 left 2e-5 px of
  error in the identity case.

## Tests

- `burst-pose-seed.test.ts` - identity, a turn right giving `f tan(angle)`,
  a tilt up giving a negative y shift, a sideways step giving
  `f * step / depth`, roll, the null cases.
