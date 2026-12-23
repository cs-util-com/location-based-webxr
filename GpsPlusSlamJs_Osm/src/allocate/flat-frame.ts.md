# `allocate/flat-frame.ts`

## Purpose

`enuFrameAt` of this package, made safe for a field that lies across 180
degrees of longitude. There one corner has 179.999 and the next -179.999, and
the plain frame puts them once around the world apart.

## Public API

- `flatFrameAt(origin): EnuFrame`: the same frame, x to the east and y to the
  north in metres. It never throws. `toLatLng` answers from -180 to 180.

## Invariants & assumptions

- Away from 180 degrees every number is the same as from `enuFrameAt`, to the
  last bit.
- Good for a few kilometres. The length of a degree is the one at the origin,
  so 1 km to the north at 50 degrees a distance of 300 m is off by 6 cm.

## Examples

```ts
flatFrameAt({ lat: -16.8, lng: 179.9999 }).toEnu({ lat: -16.8, lng: -179.9999 })
  .x; // 21
```

## Tests

`flat-frame.test.ts`: both ways across 180 degrees, and equal numbers elsewhere.
