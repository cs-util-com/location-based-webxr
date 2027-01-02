# `region/climate.ts`

## Purpose

The climate of any place on Earth, so that plants and ground fit the place
without a list of cities.

## Public API

- `climateAt(place)`: one of `CLIMATES`. Near a border it differs from place to
  place, each climate as often as its share. Ask it per tree or per plot.
- `climateSharesAt(place)`: every climate of the place with its share. Ask it
  for an area as a whole.
- `drynessAt(place)`: 0 where unwatered ground is green to 1 in a desert,
  changing smoothly. Ask it for a colour.
- `treeLineM(lat)`: the height above which no tree stands.
- `ClimatePlace`: `lat`, `lng` and, where known, `elevationM` above the sea.
  Ground above the tree line is `polar`, blurred over 400 m.

The functions that take a place throw a `RangeError` for a latitude or longitude
that is no finite number. A longitude may lie beyond 180 degrees.

## The climates

From the codes of the Koeppen-Geiger classification:

- `tropical-wet`: Af, Am. Rain all year: Singapore.
- `tropical-dry`: Aw, As. Savanna: Bangkok, Lagos.
- `desert`: BW. Cairo, Las Vegas.
- `steppe`: BS. Denver, Delhi.
- `mediterranean`: Cs. Dry summers: Rome, San Francisco.
- `temperate`: Cf, Cw. London and Tokyo, but also warm and humid Atlanta and
  high Addis Ababa: for palms the latitude has to be asked too.
- `continental`: Da, Db, also the high dry lands with snow. Moscow, Chicago.
- `boreal`: Dc, Dd. Yakutsk.
- `polar`: E. Nuuk, and high mountains.

## Invariants & assumptions

- The grid has cells of half a degree, about 55 km. Between four cell centres
  the shares are blended, so a border is as wide as a cell. A single mountain
  or a narrow coast does not show; `elevationM` helps with the first.
- The sea has the climate of the land nearest to it.
- The grid is unpacked at the first question (259,200 bytes, a few
  milliseconds). A question then takes about 3 microseconds.
- The dryness of each climate (`DRYNESS`) and the tree line are rules of thumb.
  The tree line is 4,000 m up to 30 degrees and sinks by 100 m per degree
  beyond, which is too high for the wet coasts of the far south.

## Examples

```ts
climateAt({ lat: 36.17, lng: -115.14 }); // "desert"
drynessAt({ lat: 51.51, lng: -0.13 }); // 0
```

## Tests

`climate.test.ts`: 63 places whose climate is known, smoothness, the date line
and the poles, the mix at a border, the tree line.
