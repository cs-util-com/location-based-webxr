# `geo/approx-distance.ts`

## Purpose

The distance in metres between two nearby coordinates. It is a module of its
own because `h3-proximity.ts` imports `h3-js` (about 0.5 MB in a browser), which
a page that only measures must not load.

## Public API

- `approxDistanceMetres(lat1, lon1, lat2, lon2) -> number`: equirectangular
  metres on a sphere of 6,371,000 m, the longitudes scaled at the middle
  latitude. `h3-proximity.ts` and the `geo` barrel re-export it.
- Error modes: a coordinate that is not finite gives NaN.

## Invariants & assumptions

- Longitudes are compared the short way round, so two points on either side of
  the 180 degree meridian are as close as they are on the ground.
- A sphere, not the ellipsoid: up to about 0.6 % off. For a threshold, a ranking
  or a sentence, not for placing anything.

## Examples

```ts
import { approxDistanceMetres } from 'gps-plus-slam-app-framework/geo/approx-distance';
approxDistanceMetres(50.7475, 6.4812, 50.74825, 6.4812); // about 83
```

## Tests

- `h3-proximity.test.ts` (the 180 degree meridian) and
  `h3-proximity.property.test.ts` (zero, symmetry, close to haversine), through
  the re-export.
- `approx-distance.test.ts`: the module's code imports nothing.
