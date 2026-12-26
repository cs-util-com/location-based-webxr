# `spatial/metres-per-degree.ts`

## Purpose

The one place in this package, and in the apps that use it, that knows how long
a degree is: metres per degree of latitude and of longitude at a latitude, on
the WGS84 ellipsoid. It replaces rounded constants (111,000 or 111,320 m for
both axes) that differed from each other and were up to 0.7 % off.

## Public API

- `metresPerDegreeAt(latDeg) -> { north, east }`, metres per degree:
  - `north = a (1 - e2) / (1 - e2 sin²lat)^1.5 * π / 180`
  - `east = a / sqrt(1 - e2 sin²lat) * cos(lat) * π / 180`
  - with `a = 6378137` and `e2 = 0.00669437999014`.
- Also under its own entry, `osm-h3/spatial/metres-per-degree`, for a page that
  needs this number and nothing else of the package.
- Error modes: none thrown. A latitude that is not finite gives NaN on both.

## Invariants & assumptions

- The same for a latitude and its negative.
- `north` is smallest at the equator (110,574.3) and largest at the poles
  (111,694.0). `east` is largest at the equator (111,319.5).
- **At a pole `east` is about 0 and past it negative:** a caller that divides by
  it clamps.
- The factors hold at one latitude. For a distance between two places use
  `distanceMetres`; for a margin around a box use `metresToDegrees` (`clip.ts`),
  which picks the latitudes that never make it too small.
- **It is the ruler of the city's frame** (`enuFrameAt` in `mesh/enu.ts`), so it
  must equal the one of `gps-plus-slam-js` (`metersPerDegreeAt` there), which
  places the phone. This package does not depend on that library, so the formula
  stands in both on purpose; OsmDemo's `one-ruler.test.ts` holds them together.
- `NOMINAL_METRES_PER_DEG_LAT` and `NOMINAL_METRES_PER_DEG_LNG_EQUATOR`
  (`mesh/enu.ts`) are fixed lengths for grids and tile searches, not a second
  ruler.

## Examples

```ts
import { metresPerDegreeAt } from "osm-h3";
const { north, east } = metresPerDegreeAt(50.94);
const eastM = (b.lng - a.lng) * east;
const northM = (b.lat - a.lat) * north;
```

## Tests

- `metres-per-degree.test.ts`: the published lengths at 0 and 45 degrees within
  0.1 m, symmetry, `east` at the poles, NaN, and (property) agreement within
  1 cm per degree with a meridian and a parallel measured from the ellipsoid's
  two axes alone.
