# `held-city.ts`

## Purpose

What the page holds of the city, and how a worker reply changes it: one part
per map cell, the region slabs, the below-surface outlines and the ground
paint. Plain data in and out; `city-parts.ts` draws it.

## Public API

- `HeldCity` - `parts`, `cells` and `owed` of the last reply, `slabs`,
  `underground`, `ground`. Immutable.
- `EMPTY_CITY` - nothing held: boot, and a jump to another place.
- `applyCityUpdate(held, update)` - the city after a reply about its parts.
- `drawnKeys(held)` - the keys a request carries, so the worker sees what the
  page draws.
- `partShift(built, now)` - metres to add to something built at `built`.
- `placedCity(held, now)` - every part and the slabs with their shifts, and
  whether the part's cell is still one of the city's.
- `fallbackBuildingsOf(held)` - the sum over the cells still held.

## Invariants & assumptions

- **An old part stays until it is replaced.** The same cell's new part
  replaces it. The part of a cell that left goes once nothing is owed, because
  the hole it would leave is filled by then.
- A failed build removes nothing by itself.
- A shift is the part's frame and reference height against the present ones.
  Sideways it is read at the present frame's origin. Without terrain data on
  either side nothing moves up or down.
- The geometry is `Float32Array` data, which the store cannot hold, so this
  state lives beside it.

## Examples

```ts
city = applyCityUpdate(city, reply.city);
view.render(placedCity(city, { frameOrigin, referenceHeightM }), tint);
```

## Tests

`held-city.test.ts`: replacing, leaving and failed cells, the keys, the shifts
with and without terrain data, and the counted cells.
