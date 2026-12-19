# `outer-ring.ts`

**Purpose.** Puts a coarse ring of heights around a finely spaced height field, as one grid with one `heightAt`.

## Public API

- `OuterRing`: `{ extentM, spacingM }`, how far the ring reaches from the field's centre on each axis, and its spacing.
- `NearSquare`: the field's `side`, `extentM` and `centreEnu`, all that the points depend on. So they can be asked for before the field's own heights are there.
- `outerPoints(near, ring): { x, y, onEdge }[]`: the points to fetch heights for, in the scene's frame: the ring's lattice outside the field, and on the field's edge (`onEdge`).
- `withOuterHeights(near, ring, heights): HeightfieldData`: the joined grid. `heights` has one value for each of `outerPoints`, in their order, in metres above the same zero as the field's own.

## Invariants & assumptions

- **One grid, not two.** The lines lie close together in the middle and farther apart outside, on both axes. So there is one surface to draw and no joint between two meshes that could open. The price: beside the middle the fine lines run on outward, so the squares there are long and narrow.
- **The middle does not change.** Its heights are copied, its datum and centre stay, and `heightAt` gives the same bits there.
- **The shared edge belongs to the field.** The heights given for its points are not used in the grid. They are asked for so that a caller can compare two sources where they meet, and refuse a ring that does not fit. This module does not judge that.
- **Posts beside the middle lie on the straight line between two ring points.** No height is read for them.
- **A ring is whole or not there.** A missing height throws a `RangeError`. A guess in its place would look like land.
- **The ring's lattice meets the field's edge.** The reach beyond the edge, the field's width and the ring's spacing in field squares must be whole numbers, or both functions throw a `RangeError`. `withOuterHeights` also refuses a field without heights or with a ring already.
- **What the numbers then mean:** `extentM` is the ring's end, `fine` the old extent, `total` counts the ring points beyond the edge too, `reliefM` covers the whole grid, and `nearReliefM` stays as it was.

## Example

```ts
const ring = { extentM: 5568, spacingM: 48 };
const points = outerPoints(near, ring);
const heights = await provider.elevationAt(points.map(frame.toLatLng));
if (heights.every(isMeasured)) {
  const field = heightfieldFrom(withOuterHeights(near, ring, heights));
}
```

## Tests

- `outer-ring.test.ts`: the points, once each; the middle to the bit; every ring point at its own height; the strips; no jump across the edge; the clamp beyond the ring; the numbers; the refusals; `gridOffsets` against `heightAt`.
- OsmDemo's `heightfield.plane.test.ts`: `heightAt` against a three.js mesh on the same lines, over both spacings.
- OsmDemo's `quest-beacon-placement.test.ts`: a point on the ring counts as measured, one beyond it does not.
