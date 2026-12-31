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
  - `fullShare(nowMs)`: once a frame, 0 to 1: how far what stands on the finished
    land may show (the haze around the city). It rises over 1.5 s once the full
    detail around the place has been at rest for five frames, and stays until the
    scene stands at another place.
- `COARSE_ERROR_PX` (16): the error target while the land may be coarse.

No function throws.

## Invariants & assumptions

- Create it before anything else changes the terrain's `errorTarget`: that
  value is taken as the full detail.
- **Coarse land at rest is not finished:** far mountains are missing from it. And
  the frame that asks for finer tiles still finds the old ones at rest, so the rest
  has to last.
- Later loads do not take `fullShare` back: each turn of the camera asks for tiles.
- Sea level is a height: only `null` means that there is no tile.

## Examples

```ts
const land = createWorldRelief({ terrain, relief, anchor });
land.setCoarse(true); // beside the city's own first download
if (land.landIn()) land.setCoarse(false);
```

## Tests

`world-relief.test.ts`: the three states of `landIn`, the place in radians and
after a move, `setCoarse` there and back, and
`fullShare` only with the full detail, kept through later loads, anew at a new place.
