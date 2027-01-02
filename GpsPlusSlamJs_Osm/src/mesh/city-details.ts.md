# `city-details.ts`

## Purpose

Everything a city shows near the camera only, from one call.

## Public API

- `buildCityDetails(features, options) -> { mesh, graves?, models? }`. `options`: `frame`,
  `groundHeightM?`, `box`, `colours`, `roadLiftM`, `laneLines?` (default false),
  `extras?` (`city-extras.ts`, default none). `graves` and `models`
  (`near-models.ts`) are absent where there are none.
- No error modes of its own; `features` holds every feature once.

## Invariants & assumptions

- **Bridges are worked out for lane lines only** (`withBridgeDecks`): it took half of
  the time, and in 22 cities no step changed without it. Mapped stairs on a deck would
  lie on the ground under it.
- Nothing is built outside `box`.
- Cost, seven city cells on a server CPU: 0.45 to 0.64 s (Porto, Cologne, Amsterdam,
  Paris); the mesh 0.3 to 8 MB (Sydney's marinas are the most).
- Lane lines add 0.3 to 0.5 s, 1 to 2.2 MB and 22,000 to 49,000 triangles to a cell (New
  York, Berlin, Los Angeles, Tokyo, London on hilly ground). A third of the time and more
  goes into the ribbons and the bridge decks, which the road layer works out too.

- **An extra is one line here,** with its name from the list: `city-extras.ts.md` has the
  example.

## Tests

`city-details.test.ts`: every kind reaches the build, no extra unasked, nothing outside the
box.
