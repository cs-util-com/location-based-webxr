# `worker/city-part.ts`

## Purpose

Builds the city's geometry from map features: the library's `buildCity`, plus
the areas and markers only this demo draws, plus the counters of the status
line. Outside `demo-worker.ts`, which a test cannot import.

## Public API

- `cityPartSteps(job): Steps<BuiltCityPart>`: the same as `buildCityPart` in
  steps, which is what the worker runs.
- `buildCityPart({ features, ground, clip, choices, skip?, settles?, skipSquares?,
bridgeWays?, streets?, onHouses? }) -> { geometry, groundTint?, waterPillars? }`
  - `ground`: the frame and the heights everything stands on.
  - `clip`: the drawn ground. Only areas are cut to it.
  - `choices`: `DemoCityChoices` (`city-options.ts`).
    With `nightStreets` the geometry also has `streetLights`
    (`buildStreetLights` of `osm-h3`) and each road vertex its `glow`. The lights
    are all that this part's data give, also those `skip` names: the page joins
    the parts and draws each once.
  - `skip(key)`: true for a feature another part draws. It is left out of the
    geometry and still read as a neighbour and as a marker's host.
  - `settles(key)`: true for a skipped node whose surroundings this part's data
    hold better ([`edge-markers.ts`](edge-markers.ts.md)). Its marker is given in
    `settledPoi`, apart from those the part draws.
  - `skipSquares(key)`: true for a pedestrian square whose surface is built
    apart ([`open-squares.ts`](open-squares.ts.md)). Only its surface is left
    out.
  - `bridgeWays`: ways of other cells that belong to this one's bridges. Read
    for the height of the decks, never drawn.
  - `onHouses(houses)`: takes the buildings and their counters as soon as they
    stand, at a rest, seconds before the part is finished. The part's own
    `buildings` are empty then, because the taker may move their buffers away.
  - `streets`: roads of other cells under its bridges: they lift those bridges,
    and a low one stays open over them (`CityOptions.streets`). Never drawn.

## Invariants & assumptions

- **Only areas are clipped.** Ear clipping is quadratic in a ring's size, and
  one boundary of 25 001 points took 2 657 ms of a 2 881 ms build.
- **One set of bridge decks** (`withBridgeDecks` of `osm-h3`) serves the city,
  the areas and the markers.
- Markers get their hosts from what was BUILT: an area cut away at the edge of
  the drawn ground hides no marker. Buildings come before areas, because the
  first enabled host wins.
- Hosts are looked up among all buildings, areas and filled walls the features hold,
  also the skipped ones, so a marker hides with the building another part draws. Of the
  walls only those that are also tagged as a building or a part of one can carry a
  marker. A marker made from a building comes only from one this part draws.
- A place mapped only as a building or area gets one marker, at its host's
  anchor, unless a point already marks it there.
  - A long thin wall that is mapped as a building counts as one here, though the city
    draws it as a barrier.

## Examples

```ts
const { geometry, groundTint } = buildCityPart({
  features,
  ground,
  clip,
  choices,
});
```

## Tests

`worker/city-part.test.ts`: the clip, the markers and their hosts, no double
marker, the counters, the houses handed over before the streets, and what `skip` and
`skipSquares` leave out and what they do not. `worker/plate-clip-call-site.test.ts` pins that the
worker passes the clip.
