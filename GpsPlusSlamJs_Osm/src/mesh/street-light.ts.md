# street-light.ts

## Purpose

What is lit at night: how strongly a road glows by its class, and points of light
at the mapped lamps and at regular steps along lit roads that have none mapped.
Pure data; an app turns it on after sunset.

## Public API

- `streetGlow(tags) -> number`: 0 (dark) to 1 (a primary road). By `highway`
  class; `lit=no` is 0; a path, a track or an unknown class is 0 unless the map
  says `lit`, then 0.25.
- `buildStreetLights(features, { frame, groundHeightM?, heightFor?, window })
-> Float32Array`: `STREET_LIGHT_STRIDE` (5) values per light, x, y and z in the
  scene's axes (north is -z), the strength, and 1 for a mapped lamp or 0 for an
  invented one. First the mapped lamps
  (`buildStreetFurniture`, their head's height), then the invented ones in input
  order: every `STREET_LIGHT_STEP_M` (35 m) along a road that glows at least 0.3,
  alternately left and right of the carriageway, 6 m up. Throws what
  `buildStreetFurniture` throws (a missing window).

- `joinStreetLights(parts) -> Float32Array`: the lights of cells whose data
  overlap as they are drawn together, in the same layout. A part is
  `{ lights, shift: { x, y, up } }`: what `buildStreetLights` returned and how far
  it is moved, metres to the east, to the north and up. `RangeError` for a buffer
  that is no whole number of lights.

## Invariants and assumptions

- **Why the class decides:** the lamps in the map cover a few cities only. In the
  centre cell of five large cities the count runs from 0 to about 2,800.
- **None within 24 m of another light,** mapped or invented, over all ways: a road
  drawn as two carriageways or cut into short ways gets one row, and a mapped lamp
  keeps invented ones away.
- **The order of the cells changes nothing.** Each cell gives all the lights its
  data have, also those along what another cell draws, and `joinStreetLights`
  thins them: mapped lamps first, then by strength, then by place. A mapped lamp
  of any cell keeps the invented ones of all cells 24 m away; mapped lamps under
  2 m apart are one lamp of two cells.
- A road below the surface or in a tunnel has none (`isRoad`, `isBelowSurface`).
- A country road without a `lit` tag gets lights too: the map does not say
  whether it runs through a town.

## Tests

`street-light.property.test.ts`: for any roads, lamps and holes in the ground,
finite lights inside the window with the invented ones apart; for any cells, the
same lights in every order.
`street-light.test.ts`: the classes and `lit`; the steps on both sides; mapped
lamps in place of invented ones; the spacing over two carriageways; an unlit
road; the window; joined cells in every order, with a light
of both, with moved cells and with a broken buffer; the road chunks' `glow`, only when asked, on pavements and zebras too.
