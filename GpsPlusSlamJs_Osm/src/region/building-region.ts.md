# `region/building-region.ts`

## Purpose

How houses are built at a place, in about twenty regions: which roofs, windows,
shutters, balconies and things on a roof or wall are usual there.

## Public API

- `buildingRegionAt(place)`: one of `BUILDING_REGIONS`. Near a border it differs
  from house to house, each region as often as its share.
- `buildingRegionSharesAt(place)`: the regions of a place with their shares.

Both throw a `RangeError` for a latitude or longitude that is no finite number.

## Invariants & assumptions

- A region is a habit of building, not a state: within it, poor and rich, old
  and new differ more than across some borders. What the map says about a house
  always wins.
- On either side of a border the neighbour's houses occur for 25 km
  (`BORDER_BLUR_M`), fewer the farther from it.
- Distances are right near the place only, which is all a border needs.
- A question takes about 8 microseconds. For many houses near each other ask for
  the shares once.

## Examples

```ts
buildingRegionAt({ lat: 35.68, lng: 139.77 }); // "japan"
```

## Tests

`building-region.test.ts`: 79 places in all regions, islands and both sides of
the date line among them, smoothness, the mix at a border.
