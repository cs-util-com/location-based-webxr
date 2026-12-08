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
- `forestTileFetchCells(key) → sorted H3 res-7 cells` overlapping the box
  grown by `FOREST_EXCLUSION_REACH_M` (polygon overlap).
- `forestTileTransform(key, frame) → { offsetX, offsetY, xScale }`: a tree
  stored at (x, y) stands at `(x * xScale + offsetX, y + offsetY)` in
  `frame`; `xScale = cos(frameLat) / cos(tileLat)`.
- `forestTileCacheKey(key, options, generations) → string`: the key, every
  option (defaults spelt out) and the generation of each covering cell (`-`
  when absent).
- `buildForestTile(key, input, options?) → ForestTileResult`:
  - `input`: `features` (everything touching the grown box, lat/lng, any
    order, repeats allowed), `heightAt(lat, lng)`, `loadedCells.has(cell)`,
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
- **No scene frame**: building rings come from the building features in
  lat/lng, road distances are measured in a frame at the tree, the row's
  mapped-tree clearance too; output is in the tile's frame.
- **Readiness**: a road clears at most `FOREST_EXCLUSION_REACH_M` around its
  centre line (half width plus margin, capped), so a tile needs exactly the
  fetch cells within that distance of its box.
- **Ground**: sampled at the stored (centimetre) position, so a re-height
  gives the value a fresh build would.
- **Forms** (the reference forest look): conifers 4.5-7 m wide and 13-22 m
  tall; broadleaf crowns 6.5-10.5 m across and 0.85-1.2 times that tall; row
  trees nine tenths of that; orchard trees 4.5 m times 0.75-1.25 tall, crown
  0.6 of the height. A mixed wood is half conifers (the shared rule), an
  untyped wood a quarter. Colour seed, yaw, rank and dither seed come from the
  tree's key.
- **Hedgerows**: the record reserves the `hedge` source; nothing generates
  one yet, and there is no hedgerow option until something does.

## Benchmark

`forest-tiles.bench.ts` (`pnpm run bench src/mesh/forest-tiles.bench.ts
--reporter=verbose`), Windows dev box with other jobs running, mean ms of 20
iterations. Budget: a fully wooded tile under 30 ms.

- One zoom-16 tile at 50 deg N, covered by a mixed wood with a track and ten
  houses: 30/ha 451 trees 2.3 ms; 60/ha 917 trees (14.7 KB) 6.0 ms; 120/ha
  1,820 trees 11.0 ms.
- The same tile covered by an orchard: 6 m 4,222 trees (67.6 KB) 20.2 ms; 8 m
  2,406 trees 12.0 ms; 10 m 1,510 trees 7.0 ms.
- The full wood at 60/ha under other tilings (`inventForestTrees` alone):
  zoom 15 2,158 trees 9.3 ms; zoom 16 917 trees 4.1 ms; zoom 17 225 trees
  1.0 ms; an H3 res-8 cell 2,639 trees 20.7 ms (owned by `latLngToCell`).
  Per tree the Web Mercator tiles cost about 4.3-4.6 us and the H3 cell about
  7.8 us: the H3 ownership test is the difference, and Mercator tiles nest
  into larger tiles exactly, which H3 res-8 cells do not in res-7 parents.
- The demo's 4.8 km window of tiles around each captured site, every tile
  given every feature of the capture: the woodland fixture 133 tiles, 35,786
  trees, 522 ms; the old-town fixture 141 tiles, 879 trees, 320 ms; the
  lakeside fixture 128 tiles, 200 trees, 239 ms.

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
  // tree (x, y) is at (x * t.xScale + t.offsetX, y + t.offsetY)
}
```

## Tests

- `forest-tiles.test.ts`: keys, bounds, wrap and RangeErrors; tiles around a
  point; fetch cells (cover of the grown box, a cell reached only by the
  margin); the transform (identity in its own frame; without the x scale a
  frame 5 km north is off by more than 10 cm); a wood at 60/ha, with a hole,
  outside building rings, road margins 0, 1 and 2 m, leaf shares, sizes,
  order, the rank prefix spread, repeats, density scaling; orchards (rotated
  grid, own spacing); rows (spacing, scale, mapped-tree clearance); ground
  heights and re-height; empty and polar tiles; readiness (missing cell,
  window, a road 10 m past the edge, same bytes after the cell loads); option
  RangeErrors; cache keys per option, per cell generation and per tile.
- `forest-tiles.property.test.ts`: seams (tiles over a random window hold
  the window's own generation, to 1 cm, one to one); determinism under input
  order and repeats; frame independence at 0-70 deg within 1 cm for frames up
  to 5 km away; wood density within 10 % at 30, 60 and 120/ha on random star
  woods above 5 ha; orchards and rows independent of the wood density;
  ownership bounds.
- `testdata/sites/site-forest-tiles.test.ts`: on the `woodland-hinterzarten`,
  `heidelberg-altstadt` and `lucerne-meggen` fixtures, identical counts to the
  window builder at its density, orchards and rows equal at 60/ha, woods at
  0.3 times within 20 %, and pinned per-tile counts summing to one generation.
