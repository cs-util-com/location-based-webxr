# `spatial/distance.ts`

## Purpose

The great-circle distance between two lat/lng points, in metres, taking
`LatLng` objects: the forest layer ranks tiles by it, and an app can show it
to a person. It is h3-js's `greatCircleDistance`, so it agrees with every
other distance the library measures.

## Public API

- `distanceMetres(from, to) -> number`: great-circle metres, from h3-js.
  Where h3-js returns NaN (at some exact antipodes its haversine term
  rounds past 1), it returns half the circumference instead.
- Error modes: a NaN or infinite coordinate gives NaN, never a plausible
  distance.

## Invariants & assumptions

- Symmetric, zero for the same point, finite and at most half the Earth's
  circumference for any two points, exact antipodes included.
- A sphere, not the ellipsoid: up to about 0.5 % off, which no caller
  notices.

## Examples

```ts
import { distanceMetres } from "osm-h3";
distanceMetres({ lat: 50.9375, lng: 6.9603 }, { lat: 51.2277, lng: 6.7735 }); // about 34 800
```

## Tests

- `distance.test.ts`: equal to h3-js's distance, a known distance, longitude
  shrinking with latitude, an antipode where h3-js gives NaN, and NaN kept for a NaN coordinate.
- `distance.property.test.ts`: zero from a point to itself, symmetry, and
  finite, non-negative and at most half the circumference over arbitrary
  points, and half the circumference between exact antipodes.
