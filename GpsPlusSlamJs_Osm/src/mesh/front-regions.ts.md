# front-regions.ts

## Purpose

Which of six window traditions a place belongs to, from coarse boxes of
latitude and longitude.

## Public API

- `frontRegionAt({ lat, lng }) -> FrontRegion` - `europe`, `britain`,
  `america`, `south`, `eastasia` or `tropic`. No error modes: a place in no box
  is `tropic`.

## Invariants

- The first box that holds a place wins, so the order of the boxes matters.
- A box is a likelihood, not a border: most front types are seen everywhere.

## Tests

`front-rules.test.ts`, `frontRegionAt`: eight places.
