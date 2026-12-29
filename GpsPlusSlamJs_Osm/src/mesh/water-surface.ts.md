# `mesh/water-surface.ts`

## Purpose

The exact surface of the open water as one mesh: rivers, lakes, ponds, the open
sea beside a mapped coast, and the water in fountains' basins. The ground paint
(`ground-tint.ts`) knows the same water with 2 to 4 m a texel; this is for a
page that shows it from close by.

## Public API

- `buildWaterSurface(features, { frame, grid, box, pillars? }): WaterSurfaceMesh`
  - `grid` holds the levelled heights the ground is drawn from
    (`level-water.ts`); undefined means flat ground at 0.
  - `box` in ENU metres: water is drawn in every square of the grid that
    touches it. `RangeError` for an empty or infinite one.
  - `pillars` are those that stand in the water (`City.waterPillars`).
  - Per vertex: `positions` (east, up, minus north), `waves` (a value of
    `WATER_WAVES`), `shoreM` (metres to the bank, at most `SHORE_REACH_M`), `surf`
    (how much foam lies there, 0 to 1), `flow` (the current in metres a second, east
    and minus north), `wake` (0 to 1).
  - `indices` (facing up) and `blocks`: spheres of four numbers that
    hold all the water, for asking whether any is near and in view.
  - Empty buffers where there is no water. Broken areas are left out.
- `WATER_WAVES`: see [`water-kinds.ts`](water-kinds.ts.md).

## Invariants & assumptions

- **It lies on the ground's own triangles.** Every area is cut at the grid's
  lines and at the diagonal from south-west to north-east, as the ground mesh
  is, so a small lift is enough to stay above it. At a bank the water therefore
  climbs with the ground, up to the exact edge.
- **Once per place.** Overlapping areas are one surface, a hole stays a hole,
  and what the paint lays over water (piers, pitches, car parks: tier 3 of
  `GROUND_CLASS_TIERS`) is left out. A running track is its band, not the loop
  inside it (`paintedPolygons`).
- **The sea is cut to one square at a time.** `seaMask` says on which side a
  post lies; inside a square the coast itself is the edge. No area has to be
  closed, so a coast that ends where the loaded map ends does no harm.
  Tracing the marks instead would cost the same mesh and give up the exact edge.
- **Water below ground is never drawn**, a river with `layer=-1` is
  (`openWaterAmong`).
- **A fountain's water stands in its basin**, 2 cm over the plate
  `fountain-basin.ts` draws, not on the ground.
- **Waves, foam and movement by the kind of water:** `water-kinds.ts`. The basin of a
  fountain is a pond without a bank, since each of its vertices is at the rim.
- **Banks are where water meets land** (`water-banks.ts`), exact at the vertices and
  straight between them. Neither two pieces of one river nor the end of the box
  make one; a pier's side does.
- **Corners are shared and meet corner to corner** (`water-seams.ts`), then edges are
  made finer where it is needed (`water-refine.ts`).
- Four level squares are drawn as one, always the same four: large ones then meet
  large ones, and a post on a rim is a corner only beside small ones.
- The current is that of `water-current.ts` at the vertices of water that flows, and
  the wakes of `water-wakes.ts` are laid over it.

## Cost

Whole cities of seven map cells, 3 by 3 km of flat ground, on a server CPU with the
build warm:

- Venice 144,000 triangles, 89,000 vertices, 870 ms.
- Amsterdam 103,000 and 66,000, 750 ms.
- Hamburg 59,000 and 37,000, 450 ms.
- Rio de Janeiro 36,000 and 20,000, 150 ms.
- Cologne 27,000 and 15,000, 320 ms; half of that time is the search for the water.

## Example

```ts
const level = createLevelWater()(raw, frame, openWaterAmong(features));
const { positions, waves, shoreM, indices } = buildWaterSurface(features, {
  frame,
  grid: level,
  box: { minX: -2400, minY: -2400, maxX: 2400, maxY: 2400 },
});
```

## Tests

- `water-surface.test.ts` - the exact area, an island, overlaps, a pier, covered
  water, the coast, the ground's triangles, merging without open seams, the
  banks' distances (rivers of 3, 7 and 60 m, two pieces, the end of the box, a
  basin, lakes and a coast square to the axes), the current, a wake, the longest edge, the blocks, no heights, a basin on
  a slope.
- `water-surface.property.test.ts` - the area of any star-shaped pond.
