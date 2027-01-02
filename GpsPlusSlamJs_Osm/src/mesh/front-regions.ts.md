# front-regions.ts

## Purpose

Gathers the building regions of the Earth
([`region/building-region.ts`](../region/building-region.ts.md)) into the six
habits of making windows that [`front-rules.ts`](front-rules.ts.md) knows.

## Public API

- `frontRegions() -> (at, roll) => FrontRegion` - asks for one building after
  another: `europe`, `britain`, `america`, `south`, `eastasia` or `tropic`. `roll`
  (0..1, the building's own) decides near a border, so neighbours differ there.
  Throws a `RangeError` for a place that is no finite number.

## Invariants

- The shares are asked for once per 0.05 degrees, on a grid that is the same for
  every build, so a house has one region whichever cell it is built with.

## Tests

`front-rules.test.ts`, `frontRegions`: eight places.
