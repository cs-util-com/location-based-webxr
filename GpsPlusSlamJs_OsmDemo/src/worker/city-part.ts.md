# `worker/city-part.ts`

## Purpose

Builds the city's geometry from map features: the library's `buildCity`, plus
the areas and markers only this demo draws, plus the counters of the status
line. Outside `demo-worker.ts`, which a test cannot import.

## Public API

- `buildCityPart({ features, ground, clip, choices }) -> { geometry, groundTint? }`
  - `ground`: the frame and the heights everything stands on.
  - `clip`: the drawn ground. Only areas are cut to it.
  - `choices`: `DemoCityChoices` (`city-options.ts`).

## Invariants & assumptions

- **Only areas are clipped.** Ear clipping is quadratic in a ring's size, and
  one boundary of 25 001 points took 2 657 ms of a 2 881 ms build.
- Markers get their hosts from what was BUILT: an area cut away at the edge of
  the drawn ground hides no marker. Buildings come before areas, because the
  first enabled host wins.
- A place mapped only as a building or area gets one marker, at its host's
  anchor, unless a point already marks it there.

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
marker, the counters. `worker/plate-clip-call-site.test.ts` pins that the
worker passes the clip.
