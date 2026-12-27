# `survey-points/etrs89-to-gps.ts`

## Purpose

Moves a point from ETRS89, the frame of the land registers, into the global frame GPS uses, by adding the motion of the European plate since 1989.

## Public API

- `etrs89ToGps(point, epochMs) -> { lat, lon }`: `epochMs` is the time of use (`Date.now()`). Never throws.

## Invariants and assumptions

- **Direction:** the GPS position lies north-east of the ETRS89 coordinates.
- **Size:** 0.0156 m north and 0.0192 m east per year, so 0.59 m and 0.73 m at the start of 2027.
- **Source:** the rotation of the Eurasian plate in ITRF2014: -0.085, -0.531 and 0.770 milliarcseconds a year, which PROJ ships as `ITRF2014:EURA`.
- **One vector for the whole country** instead of the full rotation: at most 8 cm off per axis in 2027 between 47 and 55 degrees north and 6 and 15 degrees east. Not for use elsewhere.
- **Why it is done although GPS is off by meters:** noise averages out along a walk and in the alignment, a constant offset does not.

## Example

```ts
const shown = etrs89ToGps(utmToLatLon({ east, north }, 32), Date.now());
```

## Tests

- `etrs89-to-gps.test.ts`: size and direction in 2027, nothing in 1989.
