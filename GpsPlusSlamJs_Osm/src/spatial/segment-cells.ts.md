# `segment-cells.ts`

## Purpose

The cells a straight segment crosses, for `cell-coverage.ts`, which covers a
line segment by segment.

## Public API

- `addSegmentCells(cells, from, to, res)`: adds the crossed cells and both end cells
  to `cells`. An end is its position and the cell it lies in, which the caller
  has computed already.

## Invariants & assumptions

- **Exactly the crossed cells.** h3's `gridPathCells` is a path through the
  grid, not along the segment: for a road it leaves out about a fifth of the
  crossed cells and takes neighbours the road never touches.
- A segment exactly on the side between two cells may cover one or both; it
  never leaves a gap.
- The walk goes on from the first cell across every side that faces the way
  ahead and that the segment touches, to the cell beyond it. When rounding puts
  an end just outside its own cell the walk does not arrive, and a second one
  goes from the other end. The cost grows with the segment's length.
- **Measured** on the lines of the ten corpus places within about 250 m (8001
  segments, best of 40, in one process): 172 ms for 25,300 cells, against
  126 ms for the 22,560 of `gridPathCells`. Crossing every touched side in
  place of the ones ahead gave the same cells in 264 ms, testing all six
  neighbours took longer still.
- The cell beyond a side is the one h3 finds a little past the side's middle,
  so a side that h3 splits in two at an icosahedron edge needs no case of its
  own.
- Straight means straight in degrees, as for the polygons. Over the length of an
  OSM segment that is the same line as a great circle.
- A segment whose ends lie on both sides of the antimeridian takes the short way
  across, whichever way its longitudes are written.
- **Not exact at h3's resolution 0.** Those cells are so wide that their sides
  bend in degrees, and the point beyond a side can fall back into the same cell.
  Against 400 points along each of 600 random segments, 5 lines lacked a cell at
  resolution 0 and none at 1 to 13. The package covers lines at 13.
- **Nor beside a pole, at any resolution.** There a straight line in degrees
  runs around the pole: with both ends within some tens of metres of it, 45 of
  2,000 random segments at resolution 13 lacked one cell. No road is there.
- No distance limit: h3's path throws for far ends, this does not.

## Examples

```ts
addSegmentCells(
  cells,
  { position: a, cell: latLngToCell(a.lat, a.lng, 13) },
  { position: b, cell: latLngToCell(b.lat, b.lng, 13) },
  13,
);
```

## Tests

Through `coverCells` in `cell-coverage.property.test.ts`, "a line covers the
cells it crosses, and no others": compared with cutting the segment to each
nearby hexagon's half-planes, for ways of several segments in one run or two,
segments up to 2 km, segments along a cell's side or beginning on one, and the antimeridian.
