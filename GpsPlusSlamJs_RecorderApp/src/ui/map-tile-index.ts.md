# map-tile-index.ts

## Purpose

Pure logic for the map of the older recordings, free of Leaflet and DOM. It decides the H3 resolution for a map zoom and groups recordings into the tiles they cross. `recordings-map.ts` draws the result.

## Public API

- `leafletZoomToH3Res(zoom): number` — map a Leaflet zoom to an H3 resolution for clustering. Floored, clamped to `[0, H3_RESOLUTION]`; a non-finite zoom degrades to the coarsest resolution (0). Monotonic non-decreasing in zoom (finer tiles as you zoom in).
- `TileIndex` (interface) - `{ res: number; tilesToRecordings: ReadonlyMap<string, Covered[]> }`. `res` is the clamped resolution all tile keys are at.
- `buildTileIndex(recordings, targetRes): TileIndex` — cluster each recording's res-11 coverage to `targetRes` (via `clusterCellsByZoom`) and group recordings by tile. A recording appears at most once per tile.
- `coverageCellLatLngs(recordings): [number, number][]` - the `[lat, lng]` of every coverage cell across the recordings, to frame a map. **Skips invalid H3 cells** (`isValidCell`) because `cells` are read verbatim from `session.json` and `cellToLatLng` throws on some corrupt indices - one bad cell must not crash the fit or drag the bounds to a bogus location.

## Invariants & assumptions

- **Clustering uses `cellToParent` (via `clusterCellsByZoom`), never hex-string truncation** - see `geo/h3-proximity.ts`. `buildTileIndex` therefore inherits the `[0, 11]` clamp and the `NaN → max res` (unclustered) behaviour; its `res` field reflects the clamped resolution actually used.
- Tile membership is sound: every recording listed under a tile genuinely clusters to that tile, and every covered tile of every recording is indexed (asserted by property tests).

## Examples

```ts
const res = leafletZoomToH3Res(map.getZoom());
const { tilesToRecordings } = buildTileIndex(recordings, res);
```

## Tests

- `map-tile-index.test.ts`: zoom to resolution, grouping and shared tiles, clamping, and `coverageCellLatLngs` skipping an invalid cell.
- `map-tile-index.property.test.ts`: for any recordings and zoom, the resolution is an integer in range and grows with the zoom; tiles are valid, complete, and list no recording twice.
