# burst-homography.ts (EXPERIMENTAL)

## Purpose

Part of the experimental burst photo merge. The 3 x 3 projective map the
robust merge registers frames with, and its conversions to and from the
rigid `BurstTransform` the drizzle merge and the lab page use.

## Public API

- `Homography` - nine numbers, row-major, mapping a reference pixel to a
  frame pixel (pixel centres at `i + 0.5`). `IDENTITY_HOMOGRAPHY`.
- `applyHomography(h, x, y)` - the mapped point as `[x, y]`.
- `multiplyHomography(a, b)` - `a` after `b`, scaled so the last entry is 1.
- `invertHomography(h)` - the inverse, or `null` when singular.
- `translationHomography(tx, ty)`.
- `homographyFromTransform(frameToRef, width, height)` - the reference to
  frame homography of a rigid transform about the image centre.
- `transformFromHomography(refToFrame, width, height)` - the rigid
  transform (frame to reference) that best matches it at the centre and
  along the x axis, or `null` when it is not invertible.
- `cornerDistance(a, b, width, height)` - the largest distance between
  the two maps' images of the four corners, in pixels.

## How it works

- Plain 3 x 3 algebra in doubles; the inverse is the adjugate over the
  determinant.
- The rigid read-back takes the shift from the centre and the roll from
  the direction the x axis maps to, so a near-rigid homography reports a
  transform the drizzle path and the export can show.

## Invariants & assumptions

- Pure, no allocation beyond the returned arrays.
- `homographyFromTransform` and `transformFromHomography` are inverses on
  rigid maps.

## Tests

- `burst-homography.test.ts` - a rigid transform round trip, inverse and
  composition order, and the rigid read-back of a fitted map.
- `burst-homography.property.test.ts` - over random homographies: the
  inverse undoes the map, the product applies its right factor first and
  is associative on points, and a rigid transform survives the trip
  through a homography.
