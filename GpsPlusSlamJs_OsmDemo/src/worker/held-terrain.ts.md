# `worker/held-terrain.ts`

## Purpose

The terrain grid the worker holds, the stamp of the heights in it, and the
record of which grid the drawn mesh was built on. It keeps the three together
so a mesh can never be recorded under heights it does not stand on.

## Public API

- `createHeldTerrain(): HeldTerrain`
  - `grid`: the grid every builder samples; `undefined` draws flat ground.
  - `gridStamp`: the stamp of the heights in `grid`, part of the mesh's build
    key (`MeshInputs.terrainStamp` in [`mesh-planner.ts`](./mesh-planner.ts.md)).
  - `heightsChanged()`: the DEM store holds new heights; `grid` is as it was.
  - `hold(grid)`: a grid sampled from the store as it is now replaces the held
    one, an empty one (`undefined`) included.
  - `meshBuilt(centre)`: the page now draws a mesh built on `grid`.
  - `meshOutdated({ centre, updatesInFlight })`: whether the held grid arrived
    too late for the drawn mesh
    ([`terrain-arrival.ts`](./terrain-arrival.ts.md) decides).

## Invariants & assumptions

- **Two stamps, because the store and the grid move at different times.** The
  DEM race's better heights reach the store as soon as they arrive; the grid is
  sampled again only when the page's `terrainUpgrade` call is answered, and
  that call waits for every upgrade still in flight. An `update` handled in
  between builds on the old grid. Under the store's stamp that mesh looked
  current when the new grid landed, so the buildings kept standing on the old
  heights.
- `gridStamp` changes only in `hold`, and only when the heights changed since
  the last `hold`: a refused upgrade is sampled again without asking for a
  rebuild.
- New heights alone do not change the build key: nothing a builder reads has
  changed yet.
- One grid is held at a time. The grid is replaced, never changed in place.

## Examples

```ts
const heldTerrain = createHeldTerrain();
heldTerrain.heightsChanged(); // the store took new heights
heldTerrain.hold(field.hasData ? field : undefined);
heldTerrain.meshBuilt(position); // after a build
const meshOutdated = heldTerrain.meshOutdated({ centre, updatesInFlight });
```

## Tests

`held-terrain.test.ts` plays the worker's order of events against the mesh
planner: a mesh built between the new heights and their grid is rebuilt once
the grid lands; new heights alone cause no rebuild; equal heights sampled
again cause none; an empty grid counts as a replacement.
