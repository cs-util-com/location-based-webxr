# `region/building-outlines.ts`

## Purpose

The rough outlines of the regions of `building-region.ts`, as corners of
longitude and latitude.

## Public API

- `BUILDING_OUTLINES`: region to its outlines. A region may have several, such
  as North America with Hawaii.

## Invariants & assumptions

- Drawn by hand after borders and coasts, good to some 20 km on land.
- Neighbours share their corners, so there is neither gap nor overlap on land.
  Where there is one, the nearest border decides.
- An outline that crosses the date line goes on beyond 180 degrees and is never
  cut.

## Examples

```ts
BUILDING_OUTLINES.korea[0].length; // 9
```

## Tests

`building-region.test.ts`.
