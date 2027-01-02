# `city-details.ts`

## Purpose

Everything a city shows near the camera only, from one call.

## Public API

- `buildCityDetails(features, options) -> { mesh, graves?, grass? }`. `options`: `frame`,
  `groundHeightM?`, `box`, `colours`, `roadLiftM`, `laneLines?` (default false),
  `graves?` (default true). `graves` is absent where there are none.
  `grass?` asks for the map of the grass (`grass-cover.ts`) and says what unmapped ground
  is; default none.
- No error modes of its own; `features` holds every feature once.

## Invariants & assumptions

- **Bridges are worked out for lane lines only** (`withBridgeDecks`): it took half of
  the time, and in 22 cities no step changed without it. Mapped stairs on a deck would
  lie on the ground under it.
- Nothing is built outside `box`.
- Cost, seven city cells on a server CPU: 0.45 to 0.64 s (Porto, Cologne, Amsterdam,
  Paris), 0.8 to 1.2 s with lane lines; the mesh 0.3 to 8 MB (Sydney's marinas are the
  most).

## Tests

`city-details.test.ts`: every kind reaches the build, nothing outside the box, grass only when asked.
