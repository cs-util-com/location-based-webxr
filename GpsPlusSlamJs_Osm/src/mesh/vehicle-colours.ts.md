# `vehicle-colours.ts`

## Purpose

The two paints of a vehicle: its body, and what goes with it (the lower part of a bus, the clothes of a cyclist).

## Public API

- `vehicleColours(kind, seed, area, livery) -> [rgb, rgb]`: sRGB, each part from 0 to 1. `seed` and `livery` are numbers from 0 to 1. Nothing throws.

## Invariants & assumptions

- **Most cars are white, grey or black,** as in any street; few are red, green or yellow. In hot areas white is more frequent.
- All buses of a town wear the livery of its `livery` number. Taxis are yellow only where they are in that area.
- The same numbers give the same paints.

## Tests

`vehicle-kinds.test.ts`: the share of quiet paints, one livery for all buses, bounds.
