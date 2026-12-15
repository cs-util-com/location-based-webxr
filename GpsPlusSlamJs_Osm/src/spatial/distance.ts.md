# `spatial/distance.ts`

## Purpose

The great-circle distance between two lat/lng points, in metres: one
implementation for every consumer that shows a distance to a person or ranks
places by it (the forest layer's request priority, an app's distance label).

## Public API

- `distanceMetres(from, to) -> number`: haversine metres on a sphere of
  6 371 000 m.

## Invariants & assumptions

- Symmetric, zero for the same point, and finite for antipodal points (the
  haversine term is clamped to 1 before `asin`).
- A sphere, not the ellipsoid: up to about 0.5 % off, which no caller
  notices. h3-js's `greatCircleDistance` uses a slightly different radius
  (6 371 008.8 m), so the two differ by about 1.4 parts per million; this
  one is kept because the forest layer's priorities were measured with it.

## Examples

```ts
import { distanceMetres } from "osm-h3";
distanceMetres({ lat: 50.9375, lng: 6.9603 }, { lat: 51.2277, lng: 6.7735 }); // about 34 600
```

## Tests

- `distance.test.ts`: a known distance, zero and symmetry, longitude
  shrinking with latitude, antipodal points finite.
