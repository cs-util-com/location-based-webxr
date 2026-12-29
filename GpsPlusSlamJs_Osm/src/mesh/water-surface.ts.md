# `mesh/water-surface.ts`

## Purpose

The exact surface of the open water as one mesh: rivers, lakes, ponds, the open
sea beside a mapped coast, and the water in fountains' basins. The ground paint
(`ground-tint.ts`) knows the same water with 2 to 4 m a texel; this is for a
page that shows it from close by.

## Public API

- `buildWaterSurface(features, { frame, grid, box }): WaterSurfaceMesh`
  - `grid` holds the levelled heights the ground is drawn from
    (`level-water.ts`); undefined means flat ground at 0.
  - `box` in ENU metres: water is drawn in every square of the grid that
    touches it. `RangeError` for an empty or infinite one.
  - `positions` (east, up, minus north), `waves` (a value of `WATER_WAVES` per
    vertex), `shoreM` (how far the nearest bank is, metres, at most
    `SHORE_REACH_M`), `indices` (facing up) and `blocks`: spheres of four numbers that
    hold all the water, for asking whether any is near and in view.
  - Empty buffers where there is no water. Broken areas are left out.
- `SHORE_REACH_M`: 12.
- `WATER_WAVES`: `sea` 1, `river` 0.45, `pond` 0.16.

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
- **Waves by width**, twice the area over the shore's length (for a round pond
  its radius): under 18 m `pond`, under 160 m `river`, else `sea`. In three steps
  only, because a river is mapped in pieces and the waves break off between two
  pieces with different values.
- **`shoreM` is exact at the vertices and straight between them.** An edge that
  runs from bank to bank (across a canal, over a corner) gets a vertex in its
  middle, or the whole edge would seem to be bank. Where two pieces of one river
  meet (closer than 5 cm) is no bank; a pier's side is one. The water of a basin
  has none, since each of its vertices is at the rim. A bank that runs exactly
  along a line of equal y is not seen: mapped banks do not.
- Level squares are joined to rectangles inside a block of 8 by 8 squares. Every
  post on a rectangle's rim is a corner, or pixels stay open beside smaller ones.

## Cost

Whole map cells, on a server CPU with the build warm:

- Amsterdam 1.5 km2 and Venice 3.5 km2: about 50,000 triangles, 130 and 280 ms.
- Rio de Janeiro 2.3 km2 with 905 coast points: under 15,000 triangles, 40 ms.
- Cologne, Porto, Bern, Rome: 8,000 to 15,000 triangles, 50 to 60 ms.
- Munich, Nairobi: under 4,000 triangles, under 50 ms.

Measured before the banks' distances. These add 2 to 7 % triangles and 40 to 75 ms
where a river with many banks is in view (London, Lucerne; 35 ms without).

## Example

```ts
const level = createLevelWater()(raw, frame, openWaterAmong(features));
const { positions, waves, indices, blocks } = buildWaterSurface(features, {
  frame,
  grid: level,
  box: { minX: -2400, minY: -2400, maxX: 2400, maxY: 2400 },
});
```

## Tests

- `water-surface.test.ts` - the exact area, an island, overlaps, a pier, covered
  water, the coast, the ground's triangles, merging without open seams, the
  waves, the banks' distances (rivers of 3, 7 and 60 m, two pieces, a basin), the
  blocks, no heights, a basin on a slope.
- `water-surface.property.test.ts` - the area of any star-shaped pond.
