# `worker/held-terrain.ts`

## Purpose

The terrain grid the worker holds, the stamp of the heights in it, and the
record of which grid the drawn mesh was built on. It keeps the three together
so a mesh can never be recorded under heights it does not stand on.

## Public API

- `createHeldTerrain(level?): HeldTerrain`; `level` makes the grid the builders
  sample from the raw one ([`ground-level.ts`](./ground-level.ts.md)), the same
  object for the same water. Without it both are one.
  - `grid`: the grid every builder samples; `undefined` draws flat ground.
  - `raw`: the same grid as it was sampled.
  - `version`: moves with every other height in `grid` and with its zero; the page
    names the one it draws.
  - `relevel()`: more of the map is held: `grid` is made from `raw` again.
  - `gridStamp`: the stamp of the heights in `raw`, part of every city part's
    build key ([`city-builder.ts`](./city-builder.ts.md)).
  - `heightsChanged()`: the DEM store may hold new heights; `grid` is as it was.
  - `hold(grid)`: a grid sampled from the store as it is now replaces the held
    one, an empty one (`undefined`) included.
  - `meshBuilt(centre)`: the mesh of this pass is built on `grid`.
  - `meshOutdated({ centre, updatesInFlight })`: whether the held grid arrived
    too late for the drawn mesh
    ([`terrain-arrival.ts`](./terrain-arrival.ts.md) decides).

## Invariants & assumptions

- **The stamp is the raw grid's.** Levelled water changes `grid` and `version`
  alone: each map cell has a stamp for its own water, so that a river in one
  cell does not build the others again.

- **Two stamps, because the store and the grid move at different times.** The
  DEM race's better heights reach the store as soon as they arrive; the grid is
  sampled again only when the page's `terrainUpgrade` call is answered, and
  that call waits for every upgrade still in flight. An `update` handled in
  between builds on the old grid. Under the store's stamp that mesh looked
  current when the new grid landed, so the buildings kept standing on the old
  heights.
- `gridStamp` changes only in `hold`, and only when `heightsChanged` was called
  since the stamp last moved and the new grid differs from the held one. So
  neither a refused upgrade nor a load that brings the held heights again asks
  for a rebuild. The stamp can grow by more than one; only whether it differs
  means something.
- **Two grids are equal when a build reads the same height from both at every
  place:** the same 32-bit heights to the last bit, centre, reach and spacing.
  The zero (`datum`) does not count for the stamp: it follows the user, each part
  names the zero it was built above and the page moves it by the difference. For
  `version` it counts, as the page measures from the grid it is sent.
  Without a tolerance, because a grid sampled again from an
  unchanged store is the very same.
  - A grid of another area differs, also where the two overlap.
  - A gap is filled with a height, and that height is compared. How many posts
    were gaps (`missing`) and the relief numbers of the status line are not: no
    builder reads them.
  - No grid twice in a row (two failed downloads) is equal: flat ground both
    times. No grid and a grid of equal heights differ.
  - The frame's origin is not compared: the grid does not know it, and a part's
    key has it beside the stamp.
- Comparing two equal grids of the largest size in use (533 by 533 posts, near
  square and outer part) takes 0.4 ms in Node on a server CPU, the near square
  alone (401 by 401) 0.2 ms. Different grids end at the first difference.
- The new grid is held also when it is equal, so whoever goes by the grid's
  identity (the forests, `forest-ground.ts`) still sees a new one.
- New heights alone do not change the build key: nothing a builder reads has
  changed yet.
- One grid is held at a time. The grid is replaced, never changed in place.

## Examples

```ts
const heldTerrain = createHeldTerrain();
heldTerrain.heightsChanged(); // the store took new heights
heldTerrain.hold(field.hasData ? field : undefined);
heldTerrain.meshBuilt(position); // before a build, which may rest
const meshOutdated = heldTerrain.meshOutdated({ centre, updatesInFlight });
```

## Tests

`held-terrain.test.ts` plays the worker's order of events against the city's
builder: a mesh built between the new heights and their grid is rebuilt once
the grid lands; new heights alone cause no rebuild; equal heights sampled
again cause none, also after a load; one post, the place, the reach or the
spacing alone is a difference; the zero alone moves only the version; a filled gap counts by its height; an empty
grid counts as a replacement, a second one in a row does not.
