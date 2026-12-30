# view-coverage.ts

## Purpose

Counts, per cell of a scanned surface, the photos that saw it, so that a person who scans can see which spots have enough. Pure: no three.js, no store. It says something about one spot, never that a scan as a whole is finished.

## Public API

- `new ViewCoverage(options?)`
  - `enough` (default `ENOUGH_PHOTOS`): photos after which a cell is complete.
  - `maxCells` (default 100 000): the most cells remembered.
  - Throws a `RangeError` unless both are positive integers.
- `addPhoto(photo, depth, grid, minObservations) -> boolean`: counts one photo for the cells it sees; true when a level changed. `photo` is a raw WebXR pose, `depth` the `DepthSample` nearest to it in time, which also gives the lens. A sample without a lens, one that is no square of readings, or a pose that is not finite counts nothing and does not throw.
- `level(key) -> number`: how far a cell is, 0 to 1, by its packed key ([cell-key.ts](cell-key.ts.md)). An unknown key is 0.
- `move(jump, grid)`: the tracking jumped; the counts go with the surface. `jump` is `rawJumpTransform` of the observation ([ar-space-correction.ts](ar-space-correction.ts.md)).
- `size`: cells that at least one photo saw. `clear()`: forget everything.
- `CoverageGrid`: the three methods of `OccupancyGrid` that are read.

## When a photo counts

- The cell's measured point lies in the picture, at least 5 % off each edge.
- It is within 5 m of the camera.
- The depth reading nearest to it, asked from where the depth was measured, is not more than 10 % closer. No reading hides nothing.
- Only the number of photos counts: not their directions, their sharpness or their distance.

## `ENOUGH_PHOTOS`

8 is a starting value. No finished splat has been compared with it. The share of the surface's cells that is complete at the end of four recorded walks, at 5 / 8 / 12 photos:

- round a building, 3.3 photos a second: 65 / 55 / 44 %
- round an object, 1.9 a second: 55 / 43 / 33 %
- round a tree, 3.6 a second: 50 / 39 / 28 %
- round a building, 0.8 a second: 10 / 2 / 0 %

From 5 to 12 the share falls by a third to a half on the three faster walks, but not the picture: they turn green in large parts at every value, and the slow walk stays mostly pale at every value. Between 16 and 46 % of the cells were seen by no photo that counts and stay pale too.

## Invariants and assumptions

- Levels never fall while the tracking holds, and the order of the photos does not matter.
- `depth.points` is the depth sampler's lattice: `side` rows of `side`, at `(i + 1) / (side + 1)`.
- The count of a cell that is carved away stays, so a thin thing that flickers in the grid can still be finished.
- Where a jump puts two cells into one, the larger count stays. A turned surface falls on the cells differently: with a jump of 5 degrees about a tenth of the counted cells merges into a neighbour and leaves small gaps, which the next photos fill.
- Above `maxCells` it drops the cells the grid no longer has, then the farthest from the photo, down to three quarters. 100 000 entries take about 5 MB; the largest walk above counted 21 000.
- Cost of a photo: one pass over the cells within 5 m. In Node on a server, 3 ms at the median and 9 ms at most on those walks. Not measured on a phone.

## Example

```ts
const coverage = new ViewCoverage();
if (coverage.addPhoto(photoPose, depthSample, grid, 2)) {
  occluder.refreshCellLevels(); // reads coverage.level(key)
}
```

## Tests

- `view-coverage.test.ts`: the count and its end, every side of the picture, distance, hiding and the place of the reading, the depth camera, the noise floor, unusable input, a cell that comes back, jumps and merging cells, the limit, `clear`, refused options.
- `view-coverage.property.test.ts`: the order of photos, levels that never fall and match the returned flag, a jump by whole cells.
