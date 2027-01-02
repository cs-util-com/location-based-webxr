# `city-details.ts`

## Purpose

Everything a city shows near the camera only, from one call.

## Public API

- `buildCityDetails(features, options) -> { mesh, graves?, models?, life?, traffic? }`. `options`: `frame`,
  `groundHeightM?`, `box`, `colours`, `roadLiftM`, `laneLines?` (default false),
  `extras?` (`city-extras.ts`, default none). `graves` and `models`
  (`near-models.ts`) are absent where there are none, and so is `traffic`
  (`city-traffic.ts`). `life` (`city-life.ts`) is what moves by itself, for the extra
  `birds`.
- No error modes of its own; `features` holds every feature once.

## Invariants & assumptions

- **Bridges are worked out for lane lines only** (`withBridgeDecks`): it took half of
  the time, and in 22 cities no step changed without it. Mapped stairs on a deck would
  lie on the ground under it.
- Nothing is built outside `box`.
- Cost, seven city cells on a server CPU: 0.45 to 0.64 s (Porto, Cologne, Amsterdam,
  Paris), 0.8 to 1.2 s with lane lines; the mesh 0.3 to 8 MB (Sydney's marinas are the
  most).

- **An extra is one line here,** with its name from the list: `city-extras.ts.md` has the
  example.

## Tests

`city-details.test.ts`: every kind reaches the build, no extra unasked, nothing outside the
box.
