# `region-cells.ts`

## Purpose

Which tile cells a regional extract can answer completely.

## Public API

- `parsePoly(text)` - the rings of an Osmosis `.poly` file, holes marked.
  Throws on a ring without `END`, a line that is no point, a ring of fewer
  than three points, a file without its own `END`, and one
  without an outer ring.
- `regionContains(rings)` - a test whether a whole bounding box lies inside.
- `regionCells(rings)` - `inside` (built) and `border` (skipped), sorted.

## Invariants & assumptions

- **The border rule.** A tile is the answer for the cell's bounding box, not
  for its hexagon. A box that reaches over the extract's polygon would get an
  answer with ground missing that looks complete, so such a cell is never
  built; the Worker fills it on demand.
- A box that no border line touches is all inside or all outside, so one
  corner then decides. Two outer rings that share a border make the boxes on
  it count as border: too careful, never wrong.
- The southwest corner is tested with `containsPoint` from `osm-h3/spatial`
  (implemented in `spatial/point-in-ring.ts`). Each ring is converted once
  to longitude as x and latitude as y for both edge and corner tests.
- Coordinates are compared in degrees, as the query does. No region across
  the antimeridian.
- A relation inside the box can still have members far outside the extract:
  see `build-region.ts.md`, "What a built tile can lack".

## Tests

`region-cells.test.ts` (the format, cut files, a spike and a hole that no
corner test sees, and an exterior box beside a subnormal edge in both
windings), `region-cells.property.test.ts` (any accepted box against
the definition, sampled).
