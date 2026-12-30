# measured-shape.ts

## Purpose

Lengths and areas of points in space, in metres with y up (WebXR and NUE alike).

## Public API

- `levelDistanceM(a, b)`: the distance as on a map. `heightDifferenceM(a, b)`: positive when `b` is higher. The length itself is `distance` in [`spacing`](spacing.ts.md).
- `neighbourPairs(items, isClosed?)`: neighbours in order; a closed outline of three or more also joins its last and first.
- `pathLengthM(points, isClosed?)`.
- `outlineArea(points, limits?): OutlineArea | null`: `levelM2` (seen from above), `planeM2` (the surface itself), `tiltDeg`, `deviationM`, `isBent`, `crosses`, and `headline`, the size to name first. Null for fewer than three points and for points on one line.
- `outlineCrossesItself(points)`.
- `fitPlane(points)`: the best plane, with `flatten(point)` for its two coordinates in it. Null as above.
- Default limits: up to 10 degrees of tilt the level size comes first; bent from the larger of 3 cm and 2 % of the width.

## Invariants & assumptions

- Pure and total for finite points; finiteness is the caller's to check.
- An outline that is not flat has no single area. Show a size with its name, and none at all when `crosses` is true.
- The first corner and the way round do not matter.

## Example

```ts
const area = outlineArea(corners);
if (area && !area.crosses)
  show(area[area.headline === 'level' ? 'levelM2' : 'planeM2']);
```

## Tests

`measured-shape.test.ts` (known sizes, tilts, a bend, crossings) and `measured-shape.property.test.ts` (any outline, first corner, way round and place).
