# `mesh/forest-tiles.ts`

## Purpose

Generates the invented trees of woods, orchards and tree rows one Web
Mercator zoom-16 tile at a time (about 393 m across at 50 deg N), packed with
`forest-tile-pack.ts`, so a worker can build, cache and reuse each tile and
the page can draw it in any scene frame.

## Public API

- Constants: `FOREST_TILE_ZOOM` 16, `FOREST_MAX_LAT` 85 (tiles whose centre
  lies poleward are built empty), `FOREST_EXCLUSION_REACH_M` 20,
  `DEFAULT_FOREST_TILE_OPTIONS` `{ woodDensityPerHa: 60, orchardSpacingM: 6,
rowSpacingM: 8, roadMarginM: 1 }`.
- `forestTileKey(lat, lng) → "16/x/y"`; RangeError for a non-finite position
  or one outside Web Mercator (85.05 deg). Longitude 180 wraps to column 0.
- `forestTileBounds(key) → Bbox`, `forestTileCentre(key) → LatLng` (the box's
  middle, the origin of the tile's frame); RangeError for a malformed key.
- `forestTilesAround(centre, radiusM) → keys` of every tile whose box comes
  within the radius, nearest first (ties by key); RangeError for a radius
  outside 0-50 km or a bad centre.
- `forestTileReachBounds(key) → Bbox`: the box grown by
  `FOREST_EXCLUSION_REACH_M`, longitudes not wrapped; every feature that can
  change the tile touches it (`forest-feature-index.ts` picks by it).
- `forestTileFetchCells(key) → sorted H3 res-7 cells` overlapping the box
  grown by `FOREST_EXCLUSION_REACH_M` (polygon overlap).
- `forestTileTransform(key, frame) → { offsetX, offsetY, xScale, yScale }`: a tree
  stored at (x, y) stands at `(x * xScale + offsetX, y * yScale + offsetY)` in
  `frame`; the scales are the metres per degree at the
  frame's origin over those at the tile's centre. The renderer leaves `yScale`
  out: about 2 mm for a frame 5 km away. The tile's centre is
  shifted by whole turns to the side nearest the frame, so a tile across the
  antimeridian lies next door.
- `fetchCellsOver(box)`: the fetch cells a lat/lng box overlaps, unsorted.
- `forestTileCacheKey(key, options, generations, treeless?) → string`: the key, every
  option (defaults spelt out) and the generation of each covering cell (`-`
  when absent). Only an `ok` tile may be cached under it: the terrain window
  and `heightAt` are not in the key, so an `outside-window` answer is asked
  again when the window moves, and a newer terrain is applied with
  `reheightForestTile`. A `not-ready` answer heals itself (its missing cell
  changes the key when it loads) but is not cached either.
- `forestTileOutsideWindow(key, window) → boolean`: whether
  `buildForestTile` would answer `outside-window` (the box not wholly
  inside `window`; never for a tile poleward of `FOREST_MAX_LAT`). The
  builder uses it, and a consumer checks a cached tile with it after its
  window moved.
- `buildForestTile(key, input, options?) → ForestTileResult`:
  - `input`: `features` (everything touching the grown box, lat/lng, any
    order; of two copies of one element the highest `version` wins, a tie
    by canonical content, so arrival order never changes the tile. The
    version arrives only with `out meta`; the plain `out geom` payloads
    carry none, so there the content decides), `heightAt(lat, lng)`, `loadedCells.has(cell)`,
    optional `window` (the terrain window);
  - `{ status: "outside-window" }` when the box is not wholly inside `window`;
    `{ status: "not-ready", missingCells }` while a covering cell is missing;
    otherwise `{ status: "ok", tile }`;
  - `ForestTile { key, centre, broadleafCount, needleCount, words, counts {
wood, orchard, row, clamped } }`, structured-cloneable.
  - RangeError for a bad key, an option out of range, an input without
    `heightAt` or `loadedCells`, and a non-finite ground height.
- `inventForestTrees(features, { box, owns }, options?) →
InventedForestTree[]`: the trees an area owns, before packing (what a tile
  is built from; the seam property compares it with the tiles).
- `forestTreeLatLng(tile, index)`: where a stored tree stands.
- `reheightForestTile(tile, heightAt) → ForestTile`: a copy with every
  ground height sampled again; the tile given is untouched.
- Options and their ranges: `woodDensityPerHa` above 0, at most 2,000;
  `orchardSpacingM` and `rowSpacingM` 2-100; `roadMarginM` 0-10.

## Invariants & assumptions

- **Ownership by point**: a tree belongs to the tile containing its point
  (west and north edges included). Each tile walks the shared grids of
  `tree-grid.ts` over its own box and keeps what it owns, so the union of the
  tiles over any window equals one generation over that window.
- **Order**: broadleaf first, then conifers, each by seeded rank (ties by
  key), so any share of a run is a prefix that thins the wood evenly.
- **Determinism**: features are de-duplicated by feature key and visited in
  key order; the same key and input give identical bytes in any input order.
- **No scene frame**: exclusion rings come from the buildings, building
  parts and tall structures with a height above ground (the solids the city
  extrudes; an outline its parts fill is kept whole, where the window builder
  keeps only the parts), in lat/lng, road distances are measured in a frame at the tree, the row's
  mapped-tree clearance too; output is in the tile's frame.
- **Readiness**: a road clears at most `FOREST_EXCLUSION_REACH_M` around its
  centre line (half width plus margin, capped), so a tile needs exactly the
  fetch cells within that distance of its box. The box's longitudes are
  wrapped into range first: the edge tiles grow past 180 deg, where H3 would
  find no cell. The wrap is for the fetch cells only: generation treats
  longitude linearly, so features across the antimeridian do not reach an
  edge tile's trees (the antimeridian is not handled, as elsewhere in the
  package).
- **Ground**: sampled at the stored (centimetre) position, so a re-height
  gives the value a fresh build would.
- **Forms** (chosen to read as mature temperate trees at a walker's
  distance): conifers 4.5-7 m wide and 13-22 m
  tall; broadleaf crowns 6.5-10.5 m across and 0.85-1.2 times that tall; row
  trees nine tenths of that; orchard trees 4.5 m times 0.75-1.25 tall, crown
  0.6 of the height. A mixed wood is half conifers (the shared rule), an
  untyped wood a quarter. Colour seed, yaw, rank and dither seed come from the
  tree's key.
- **Hedgerows**: the record reserves the `hedge` source; nothing generates
  one yet, and there is no hedgerow option until something does.

## Benchmark

`forest-tiles.bench.ts` measures it; run `pnpm run bench
src/mesh/forest-tiles.bench.ts --reporter=verbose` to re-measure (times are
local, so none are recorded here). The budget: a fully wooded tile under
30 ms on a desktop, so a phone at about five times stays near 150 ms, the
longest a mesh or terrain job may wait behind a tile in the worker.

- What the data decides (not the machine): a zoom-16 tile at 50 deg N fully
  covered by a mixed wood holds 451, 917 and 1,820 trees at 30, 60 and
  120/ha (917 trees are 14.7 KB); covered by an orchard, 4,222, 2,406 and
  1,510 trees at 6, 8 and 10 m (4,222 are 67.6 KB). An orchard tile is the
  densest source, about 4.6 times a wood tile, and its time scales with its
  trees.
- At the time of writing the wood tile at 60/ha took about a fifth of the
  budget and the 6 m orchard tile about two thirds.
- Tiling, measured once on the same wood: per tree an H3 res-8 cell owned
  by `latLngToCell` costs about 1.7 times a Web Mercator tile (the H3
  ownership test is the difference), and Mercator tiles nest exactly into
  larger tiles, which res-8 cells do not into res-7 parents. A 1.7 times gap
  is unlikely to reverse.
- This rests on one latitude (50 deg N) and one wood shape. A Mercator
  tile's ground area scales with cos(lat) squared, so a tile at 20 deg N
  holds about 2.1 times the trees of one at 50 deg N and takes about that
  much longer; a 6 m orchard tile there would overrun the budget, the case that
  would argue for zoom 17 at low latitudes.

## Examples

```ts
const result = buildForestTile(forestTileKey(lat, lng), {
  features,
  heightAt: (lat, lng) => terrain.heightAt(lat, lng),
  loadedCells,
  window: terrainWindow,
});
if (result.status === "ok") {
  const t = forestTileTransform(result.tile.key, sceneFrame);
  // tree (x, y) is at (x * t.xScale + t.offsetX, y * t.yScale + t.offsetY)
}
```

## Trees in areas without any

`parkTrees` and `cemeteryTrees` (both default false) scatter a few trees over the areas
of `ForestTileInput.treeless` (`treeless-areas.ts.md`). They are packed as `wood`. The
cache key names both options; without them every tile is what it was, byte for byte.

## Tests

- `forest-tiles.test.ts`: keys, bounds, wrap and RangeErrors (leading zeros
  too); tiles around a point, their columns wrapped and measured across the
  antimeridian; fetch cells (cover of the grown box, a cell reached only by the
  margin, the edge tiles whose grown box crosses the antimeridian); the
  transform (identity in its own frame; without the x scale a frame 5 km
  north is off by more than 10 cm; a tile across the antimeridian a few
  hundred metres away); a wood at 60/ha, with a hole, outside
  building and `building:part` outlines (every outer ring of a multipolygon
  building) but not underground ones, outside a
  mast with a height but not one without, road margins 0, 1 and 2 m, the
  road clearance capped at the exclusion reach (a 60 m road 25 m outside
  leaves the edge planted; through the tile it clears exactly 20 m), an
  overlapped cell planted once by the wood whose key sorts first in any input
  order, leaf shares, sizes,
  order, the rank prefix spread, repeats, two versions of one wood in
  either order (the newest wins) and a version tie, density scaling; orchards (rotated
  grid, own spacing); rows (spacing, scale, mapped-tree clearance); ground
  heights and re-height; empty and polar tiles; readiness (missing cell,
  window, a road 10 m past the edge); option
  RangeErrors; cache keys per option, per cell generation and per tile.
- `forest-tiles.property.test.ts`: seams (tiles over a random window hold
  the window's own generation, to 1 cm, one to one, with two overlapping
  woods of opposite leaf types); determinism under input
  order and repeats, and under any order of three edited copies of one wood
  at mixed versions; frame independence at 0-70 deg within 1 cm for frames up
  to 5 km away; wood density within 10 % at 30, 60 and 120/ha on random star
  woods above 5 ha; orchards and rows independent of the wood density;
  ownership bounds on all four edges.
- `testdata/sites/site-forest-tiles.test.ts`: on the `woodland-hinterzarten`,
  `heidelberg-altstadt` and `lucerne-meggen` fixtures, identical counts to the
  window builder at its density, orchards and rows equal at 60/ha, woods at
  0.3 times within 20 %, and pinned per-tile counts summing to one generation.
