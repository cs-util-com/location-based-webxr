# `city-life.ts`

## Purpose

Everything in a city that moves by itself, built once in the worker.

## Public API

- `buildCityLife(features, { frame, box, groundHeightM?, climate?, roadLiftM }) -> CityLife`. Each feature once. Without `climate`, that of the place.
- `CityLife`: `paths` of all kinds together, `birds`.
- `lifeBuffers(life)`: the buffers to move to the page instead of copying them.

## Adding a kind of life

A field of `CityLife` (or paths with a new `kind`), a line in `buildCityLife`, a line in `lifeBuffers`, and an actor on the page (`three/life-view.ts.md`).

## Invariants & assumptions

- One climate for the whole build, asked at the middle of a cell of a tenth of a degree: near a border single places differ, and a town would have the birds of two.
- The ground (`life-ground.ts`) is worked out once for all kinds.

## Cost

0.15 to 0.25 s for one dense map cell on a desktop processor, under 0.1 MB.

## Tests

`city-life.test.ts`: the parts, every buffer in the list, the climate of the place.
