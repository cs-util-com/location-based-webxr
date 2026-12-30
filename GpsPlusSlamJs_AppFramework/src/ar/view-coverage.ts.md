# view-coverage.ts

## Purpose

Keeps, per cell of a scanned surface, how many photos saw it and from how far apart, so that a person who scans can see which spots have enough. Pure: no three.js, no store. It says something about one spot, never that a scan as a whole is finished.

## Public API

- `new ViewCoverage(options?)`
  - `enough` (default `ENOUGH_PHOTOS`): photos after which a cell is complete.
  - `enoughDeg` (default `ENOUGH_SPREAD_DEG`): degrees of spread after which a cell is complete.
  - `maxCells` (default 100 000): the most cells remembered.
  - Throws a `RangeError` unless `enough` and `maxCells` are positive integers and `enoughDeg` is above 0 and at most 90.
- `addPhoto(photo, depth, grid, minObservations) -> boolean`: counts one photo for the cells it sees; true when a level changed (the first photo of a cell changes none). `photo` is a raw WebXR pose, `depth` the `DepthSample` nearest to it in time, which also gives the lens. A sample without a lens, one that is no square of readings, or a pose that is not finite counts nothing and does not throw.
- `level(key) -> number`: how far a cell is, 0 to 1 (next section), by its packed key ([cell-key.ts](cell-key.ts.md)). An unknown key is 0.
- `move(jump, grid)`: the tracking jumped; photos and directions go with the surface. `jump` is `rawJumpTransform` of the observation ([ar-space-correction.ts](ar-space-correction.ts.md)).
- `size`: cells that at least one photo saw. `clear()`: forget everything.
- `CoverageGrid`: the three methods of `OccupancyGrid` that are read.

## When a photo counts

- The cell's measured point lies in the picture, at least 5 % off each edge.
- It is within 5 m of the camera.
- The depth reading nearest to it, asked from where the depth was measured, is not more than 10 % closer. No reading hides nothing.
- Its sharpness and its distance do not matter.

## The level

- `min(1, photos / enough) * min(1, spread / enoughDeg)`.
- The spread is the angle whose cosine is the length of the mean of the unit directions from the cell to the cameras: 0 from one place, half the angle between two places with as many photos each. It never exceeds 90 degrees.
- So a person who stands still finishes nothing, however many photos that makes: the level stays near 0.
- Once a cell has its 8 photos, one whose direction lies within half of `enoughDeg` (10 degrees) of the cell's mean direction adds nothing: it is one more from the same side. So after 100 photos from one side, 8 from 40 degrees away complete the cell, and fewer from farther; otherwise the first side would outweigh them.
- It is a share of `enoughDeg`, because it has to stay below it: the photos that would complete the cell would be left out else.
- A complete cell counts no more photos and stays complete. More photos from one side only would bring its mean direction back to that side. An unfinished cell can lose a little that way.

## `ENOUGH_PHOTOS` and `ENOUGH_SPREAD_DEG`

8 photos and 20 degrees are starting values. No finished splat has been compared with them. The share of the surface's cells (16 cm) that is complete at the end of four recorded walks, with 8 photos and 10 / 20 / 35 degrees, and by the number of photos alone:

- round a building, 3.3 photos a second: 32 / 23 / 11 %, alone 56 %
- round an object, 1.9 a second: 43 / 40 / 33 %, alone 43 %
- round a tree, 3.6 a second: 25 / 15 / 3 %, alone 40 %
- round a building, 0.8 a second: 3 / 2 / 2 %, alone 3 %

The values at 35 degrees were measured with every photo adding. Leaving out the photos close to the mean direction changes little on these walks, because nobody stood still for long on them. At 20 degrees, by the share of the spread that is close (every photo adds / 0.25 / 0.5 / 0.75):

- round a building, 3.3 photos a second: 22.1 / 22.2 / 22.5 / 22.7 %
- round an object: 40.5 % at each
- round a tree: 12.9 / 13.4 / 14.7 / 15.6 %
- round a building, 0.8 a second: 2.4 % at each

At 10 degrees no value moves by more than 0.5 points.

A walk past a wall sees each spot from fewer sides than a walk round a small object, so there the angle decides more. By the number of photos alone, at 5 / 8 / 12 photos:

- round a building, 3.3 photos a second: 65 / 55 / 44 %
- round an object, 1.9 a second: 55 / 43 / 33 %
- round a tree, 3.6 a second: 50 / 39 / 28 %
- round a building, 0.8 a second: 10 / 2 / 0 %

From 5 to 12 photos the share falls by a third to a half on the three faster walks; the slow walk stays mostly pale at every value. Between 16 and 46 % of the cells were seen by no photo that counts and stay pale too.

## Invariants and assumptions

- A complete cell stays complete while the tracking holds. Until a cell has its 8 photos, their order does not matter.
- `depth.points` is the depth sampler's lattice: `side` rows of `side`, at `(i + 1) / (side + 1)`.
- What is known of a cell that is carved away stays, so a thin thing that flickers in the grid can still be finished.
- A jump turns the directions with the surface. Without that, a turn of the frame would look like a walk round the spot. Where it puts two cells into one, their photos and directions add up; a complete one can fall just below complete then. A turned surface falls on the cells differently: with a jump of 5 degrees about a tenth of the counted cells merges into a neighbour and leaves small gaps, which the next photos fill.
- Above `maxCells` it drops the cells the grid no longer has, then the farthest from the photo, down to three quarters. The largest walk above counted 23 000.
- Cost of a photo: one pass over the cells within 5 m. In Node on a desktop, 0.3 to 3.4 ms at the median and below 10 ms for 95 % on those walks. Not measured on a phone.

## Example

```ts
const coverage = new ViewCoverage();
if (coverage.addPhoto(photoPose, depthSample, grid, 2)) {
  occluder.refreshCellLevels(); // reads coverage.level(key)
}
```

## Tests

- `view-coverage.test.ts`: the number and the spread, standing still and walking round, the other side after 100 photos from one, a complete cell that stays so, every side of the picture, distance, hiding and the place of the reading, the depth camera, the noise floor, unusable input, a cell that comes back, jumps with their turn, merging cells, the limit, `clear`, refused options.
- `view-coverage.property.test.ts`: the order of photos, levels from 0 to 1 that match the returned flag, complete cells that stay complete, a jump by whole cells.
