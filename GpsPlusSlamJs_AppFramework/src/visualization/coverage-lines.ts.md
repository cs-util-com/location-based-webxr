# coverage-lines.ts

## Purpose

Draws a meshed surface as the sides of its quads and shows on them how far each spot is: thin and pale at 0, clearer with each step, green and thin with a light coat at 1. It is the `'view-coverage'` skin of [`OcclusionMesh`](occlusion-mesh.ts.md), which owns it and hides what lies behind the surface.

## Public API

- `new CoverageLines(now?)`: `now` is a monotonic clock in milliseconds, for tests.
- `mesh`: the `THREE.Mesh` to put under the AR world group.
- `setSurface(positions, indices, cells, level)`: a new surface. `indices` are quads as every mesher emits them (`a b c`, `a c d`), `cells` the packed cell key per vertex (`vertexCells` of the mesher). Without `cells` everything is drawn at level 0. Tell `setLevels` of new levels first: a cell that stood still starts at its own level, without a step.
- `setLevels(level)`: the levels changed, the surface did not. Nothing is sent to the GPU when none did.
- `dispose()`: frees the geometry and the material. Take the mesh out of the scene yourself.
- `CellLevel`: `(key) => number`, 0 to 1. `FOLLOW_MS`: 260, the time constant of a step.

No method throws for the meshers' own output; other index layouts are not checked.

## Invariants and assumptions

- **Its own geometry:** the shader needs the place of a pixel in its quad, so every quad has four corners of its own: 16 bytes each, plus 24 bytes of indices per quad. A surface of 33 000 cells takes 7 MB.
- **Smooth steps on the GPU:** each corner carries the level before and the level to come, and the shader moves between them by the time since the last change. No upload per frame.
- **A rebuild does not show:** a cell whose level still moves goes on from the one on the screen; every other starts at its own. Only the moving ones are remembered, because that was the slowest part of a rebuild.
- **Line width in page pixels,** also in AR, where the picture has a size of its own.
- **Drawn after the surface that hides,** 2 cm nearer to the camera, without writing depth. Where the sides of the quads run together, far away or at a flat angle, the lines fade.
- Cost on the main thread at 33 000 cells, in Node on a desktop: about 26 ms for a new surface, 11 ms for new levels. Not measured on a phone.

## Example

```ts
const lines = new CoverageLines();
arWorldGroup.add(lines.mesh);
lines.setSurface(positions, indices, vertexCells, (key) => coverage.level(key));
```

## Tests

- `coverage-lines.test.ts`: the corners of a quad, the level of each cell, following a step, going on after a rebuild, remembering only what moves, freeing the old geometry at a new surface and all at `dispose`, no needless upload, a surface without cells, the line width.
- `coverage-lines.property.test.ts`: for any cells and levels, the triangles of the shared surface at the level of their cell, no step outside the levels asked for, a rebuild that moves nothing.
- `occlusion-mesh.view-coverage.test.ts`: from the grid to these attributes, with and without a rebuild.
- The shader itself runs only on a GPU; no automatic test looks at the picture.
