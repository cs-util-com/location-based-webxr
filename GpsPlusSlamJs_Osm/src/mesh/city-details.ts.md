# `city-details.ts`

## Purpose

Everything a city shows near the camera only, from one call.

## Public API

- `buildCityDetails(features, options) -> { mesh, graves? }`. `options`: `frame`,
  `groundHeightM?`, `box`, `colours`, `roadLiftM`, `laneLines?` (default false),
  `graves?` (default true). `graves` is absent where there are none.
- No error modes of its own; `features` holds every feature once.

## Invariants & assumptions

- Bridges are settled once here (`withBridgeDecks`), for steps and lanes on them.
- Nothing is built outside `box`.
- Cost, five city cells of 5 km2 on a server CPU: 0.4 to 0.9 s together; the mesh 0.3
  to 8 MB (Sydney's marinas are the most).

## Tests

`city-details.test.ts`: every kind reaches the build, nothing outside the box.
