# `vehicle-kinds.ts`

## Purpose

What drives where: the kinds of vehicles with their sizes, how often each is seen in a part of the world, and the side of the road traffic keeps to.

## Public API

- `VEHICLE_KINDS`, `VehicleKind`, `vehicleNumber(kind)`: every kind; its place in the list is its number in the buffers.
- `VEHICLE_SIZE_M`: length, width and height. Traffic keeps its distances by it, and the models have it.
- `VehicleArea`, `vehicleAreaAt(place)`: the area a place is in; Europe is what no other box holds.
- `vehicleFor(area, share)`: the everyday vehicle for a number from 0 to 1; a number outside gives the first or last of the mix.
- `drivesLeft(place)`: whether traffic keeps left.
- `cyclistsPerKm(place)`: how many ride on a kilometre of cycle lane: 18 in the Low Countries and Denmark, 9 in the rest of Europe and in Japan, 5 elsewhere. Chosen by eye; no count stands behind them.

Nothing throws.

## Invariants & assumptions

- **Coarse boxes, no borders:** areas and left-hand traffic come from a few boxes of latitude and longitude. Near a border between a country that keeps left and one that keeps right the side can be wrong. Mapped one-way streets are right in any case.
- The shares are estimates of what is usual in a street, not statistics.
- Buses and bicycles are in no mix of parked cars: where they drive is decided by the lanes (`traffic-flow.ts`).

## Tests

`vehicle-kinds.test.ts`: shares, areas, the side of the road, cyclists, sizes.
