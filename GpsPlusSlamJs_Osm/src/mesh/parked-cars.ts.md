# `parked-cars.ts`

## Purpose

Cars that stand along the kerb: where the map names parking beside a street, and by a guess in the streets of a dense town.

## Public API

- `buildParkedCars(features, roads, options) -> Float32Array`: `PARKED_FIELDS` numbers a car: east, up, minus north, heading, the slopes ahead and to the right, kind, seed. `roads` are those of `trafficRoads`. Empty where none stands; nothing throws.

## Invariants & assumptions

- **Each place is drawn from its street's number and its place in the row,** so it is the same at every visit, whatever else is loaded.
- Kept free: junctions (6 m from their edge), crossings, mouths of drives, 11 m round a bus stop, trees, lamps, bollards, tram tracks, the lanes of other streets, and houses.
- **Guessed rows follow the houses:** none where less than 14 % of the ground is built on, full from 34 %. A village has its cars in its yards.
- A car stands on the drawn road, or on the pavement beside it, tilted with it.
- Parking that is mapped as an area, and car parks, are not filled.

## Tests

`parked-cars.test.ts`: mapped sides and directions, dense town and village, everything that is kept free, and for any bend and slope: on the ground, in no house and in no other car.
