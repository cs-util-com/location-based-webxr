# `worker/far-land-mesh.ts`

## Purpose

Builds the mesh of the land around the city's ground: a square ring of coarse
squares with the land's triangles first and the sea's after them.

## Public API

- `buildFarLandMesh(ground, ring, heights, sea, seaAt) -> FarLandMesh`
  - `heights` and `sea` hold a value per post, row by row from the south-west;
    those on and inside the ground's edge are not read.
  - `seaAt(height)` judges the posts of the ground's own edge.
- `ringLattice(ground, ring)`: posts per axis, and the range of squares the
  ground covers.
- `FarLandMesh`: positions (east, north, height above `datum`), normals,
  `indices` with the first `landIndices` of them land, and the place.

## Invariants & assumptions

- **The inner edge takes every post of the ground's edge**, at the ground's own
  heights, so there is no gap where the two meet, though the ground's posts are
  four times as close. A square that meets the ground is fanned out from a
  corner that is not on the edge.
- **The ground's posts must lie on the ring's lattice**; anything else throws a
  `RangeError`.
- **The shore runs at an angle.** A triangle with wet and dry posts is cut half
  way between them; the new points are shared, so no crack opens.
- The triangles face up, and every place between the two squares is covered
  once.

## Examples

```ts
const mesh = buildFarLandMesh(grid, FAR_LAND, heights, sea, (h) => h === 0);
geometry.addGroup(0, mesh.landIndices, 0);
```

## Tests

`far-land.test.ts`, through `readFarLand`.
