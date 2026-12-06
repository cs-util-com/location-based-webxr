# burst-transform.ts (EXPERIMENTAL)

## Purpose

Part of the experimental burst photo merge. The 2D motion model between
burst frames: a rotation about the image centre plus a translation. Hand
shake over a burst of a fraction of a second is well described by it once
the scene is far compared with the camera's travel; parallax and rolling
shutter are not (see the plan's limits).

## Public API

- `BurstTransform { dx, dy, rotationRad }` - maps a pixel point `p` to
  `R(rotationRad) (p - c) + c + (dx, dy)`, with `c` the image centre and y
  pointing down.
- `IDENTITY_TRANSFORM` - frozen zero transform.
- `applyTransform(t, x, y, cx, cy): [x, y]`.
- `invertTransform(t)` - the exact inverse.
- `relativeTransform(frameToCommon, refToCommon)` - frame to reference:
  `inverse(refToCommon)` after `frameToCommon`.

## Invariants & assumptions

- The same centre must be used when applying a transform as when it was
  estimated; the merge always uses the frame centre.

## Tests

- `burst-transform.test.ts` - rotation about the centre then translation,
  the composition order of `relativeTransform` (fast-check property), the
  identity of a frame relative to itself.
- `burst-transform.property.test.ts` - the inverse round trip, double
  inversion, a frame relative to itself and the composition through the
  common frame, on random transforms and points.
