# `worker/forest-ground.ts`

## Purpose

The heights the worker's forest tiles stand on (`ForestWorld.heights` in
osm-h3's `createForestProvider`), and the stamp the forest cache re-heights by.

## Public API

- `createForestGround({ held, fieldOf })` returns a `ForestGround`, a call
  that gives `{ stamp, heightAt(lat, lng) }` as of now:
  - `held()`: the grid the worker holds (`terrain`) and the frame origin it
    was sampled in (`TerrainLoads.frameOrigin`);
  - `fieldOf(grid)`: its sampler (the worker's identity-keyed
    `createHeightfieldCache`).

## Invariants & assumptions

- **The stamp moves exactly when the held grid or its origin is replaced**
  (object identity; the worker replaces the grid wholesale and never
  changes it in place). A stamp that moved earlier, when the DEM cache
  improves and before the grid is sampled again, would be wrong: a tile built
  in that gap under it would be cached on the old heights and never
  re-heighted.
- **`heightAt` samples the grid of its own stamp**, read at the call, so a
  reply's heights and its stamp always agree.
- With no grid or no origin, `heightAt` is flat zero.

## Examples

```ts
const forestGround = createForestGround({
  held: () => ({ terrain, origin: terrainLoads.frameOrigin }),
  fieldOf: fieldFor,
});
createForestProvider({ world: { ...world, heights: forestGround }, ... });
```

## Tests

`worker/forest-ground.test.ts`: the stamp kept while the grid is the same
and moved when the grid or its origin is replaced; the heights of the
stamp's own grid even after the grid changed, and flat zero with none.
