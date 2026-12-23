# `world-relief.ts`

## Purpose

The globe's relief around the place, as [`world-trial.ts`](./world-trial.ts.md)
asks about it: whether the land is there, and whether it may stay coarse. Its
own module because [`world-globe.ts`](./world-globe.ts.md) needs a GPU.

## Public API

- `createWorldRelief({ terrain, relief, anchor }) -> WorldRelief`
  - `landIn()`: the terrain answers with a height at the place of now, and the
    relief is at rest.
  - `setCoarse(coarse)`: a few coarse tiles only (`COARSE_ERROR_PX`), or the
    error target the terrain had when this was created.
- `COARSE_ERROR_PX` (16): the error target while the land may be coarse.

No function throws.

## Invariants & assumptions

- Create it before anything else changes the terrain's `errorTarget`: that
  value is taken as the full detail.
- Sea level is a height: only `null` means that there is no tile.

## Examples

```ts
const land = createWorldRelief({ terrain, relief, anchor });
land.setCoarse(true); // beside the city's own first download
if (land.landIn()) land.setCoarse(false);
```

## Tests

`world-relief.test.ts`: the three states of `landIn`, the place in radians and
after a move, and `setCoarse` there and back.
