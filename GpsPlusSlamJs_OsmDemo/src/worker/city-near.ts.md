# `worker/city-near.ts`

## Purpose

Builds the city's details near the camera over all its map cells, for `near-view.ts`.

## Public API

- `buildCityNear({ features, ground, grid, window, scheme, detail }): CityDetails` -
  `buildCityDetails` of the library, on the painted ground and within 2400 m of the
  heights' middle, in the scheme's colours, over the paths as the page lifts them.
  With `detail.grass` also the map of the grass, round the heights' middle: that is where
  the visitor is, also beside the edge of the loaded map.

## Invariants & assumptions

- All cells at once: one mesh is one draw. `city-builder.ts` builds it for the user's
  cell first and over all cells once every one is there or given up, and reports an
  error as `nearFailed`.

## Tests

`city-near.test.ts`: both ends, steps over their path, grass only when asked. `city-builder.test.ts` ("the
details near the camera"): when it is built.
