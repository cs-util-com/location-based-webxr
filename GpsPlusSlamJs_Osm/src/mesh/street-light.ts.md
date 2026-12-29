# street-light.ts

## Purpose

What is lit at night: how strongly a road glows by its class, and points of light
at the mapped lamps and at regular steps along lit roads that have none mapped.
Pure data; an app turns it on after sunset.

## Public API

- `streetGlow(tags) -> number`: 0 (dark) to 1 (a primary road). By `highway`
  class; `lit=no` is 0; a path, a track or an unknown class is 0 unless the map
  says `lit`, then 0.25.
- `buildStreetLights(features, { frame, groundHeightM?, heightFor?, window, skip? })
-> Float32Array`: `STREET_LIGHT_STRIDE` (4) values per light, x, y and z in the
  scene's axes (north is -z) and the strength. First the mapped lamps
  (`buildStreetFurniture`, their head's height), then the invented ones in input
  order: every `STREET_LIGHT_STEP_M` (35 m) along a road that glows at least 0.3,
  alternately left and right of the carriageway, 6 m up. Throws what
  `buildStreetFurniture` throws (a missing window).

## Invariants and assumptions

- **Why the class decides:** the lamps in the map cover a few cities only. In the
  centre cell of five large cities the count runs from 0 to about 2,800.
- **None within 24 m of another light,** mapped or invented, over all ways: a road
  drawn as two carriageways or cut into short ways gets one row, and a mapped lamp
  keeps invented ones away.
- `skip` leaves out what an earlier cell draws; its lights still count for the
  spacing, so two cells do not both light one street.
- A road below the surface or in a tunnel has none (`isRoad`, `isBelowSurface`).
- A country road without a `lit` tag gets lights too: the map does not say
  whether it runs through a town.

## Tests

`street-light.test.ts`: the classes and `lit`; the steps on both sides; mapped
lamps in place of invented ones; the spacing over two carriageways; an unlit
road; skipped ways and the window; the road chunks' `glow`, only when asked, on pavements and zebras too.
