# `survey-points/utm.ts`

## Purpose

Converts between latitude and longitude and the UTM grid of zones 32 and 33 on the GRS80 ellipsoid, which the land registers use (ETRS89/UTM). The forward direction builds the request box, the inverse places the points.

## Public API

- `latLonToUtm(point, zone) -> { east, north }`: meters.
- `utmToLatLon(position, zone) -> { lat, lon }`: degrees.
- `UtmZone`: `32 | 33`. `UtmPosition`, `LatLon`: the two shapes.
- Neither function throws. Input that is not finite gives `NaN`.

## Invariants and assumptions

- **Method:** the Krüger series to the fourth order in the third flattening.
- **Exactness:** compared with PROJ at random points between 47 and 56 degrees north, up to 4 degrees from the central meridian, in both zones: the inverse within 0.002 mm, the forward direction within 0.0002 mm.
- **Input is not checked:** callers pass a fix or a coordinate they have validated.
- The datum is not changed here: ETRS89 in, ETRS89 out. The step to the frame of GPS is `etrs89-to-gps.ts`.
- Written here instead of taking `proj4` as a dependency: one projection in two zones is about 50 lines.

## Example

```ts
const { east, north } = latLonToUtm({ lat: 0, lon: 9 }, 32); // 500000, 0
```

## Tests

- `utm.test.ts`: six reference values from PROJ, both ways, to 1 mm.
- `utm.property.test.ts`: there and back is the same point.
