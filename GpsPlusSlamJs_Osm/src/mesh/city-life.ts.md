# `city-life.ts`

**Purpose:** where things move or stand in a city, from the map: routes for
cars, trams, trains, people, bicycles, ferries and ships, and places of parked
cars, moored boats, flocks, herds, flags and turbines. A trial.

- `buildCityLife(features, { frame, groundHeightM, box, roadLiftM, water })`
  returns plain buffers in the frame of the city's meshes (east, up, minus
  north); `lifeBuffers` lists them for a transfer. Every feature once.
- `lifeRandom(seed)`: 0 to 1, the same on every machine. `flagCode(country)`:
  two letters as a number, 0 for none.

## What is mapped and what is guessed

- From the map: the ways, `oneway`, `lanes`, stops, `parking:*`, car parks,
  piers, water, squares, pastures, flagpoles and their `country`, turbines.
- Guessed: how many there are. Cars by the road's class, people by the shops
  within 90 m, cars at the kerb by how closely houses stand where no `parking:*`
  tag says it, cows on meadows away from houses.
- Traffic keeps left in the boxes of `LEFT_HAND`.

## Invariants and assumptions

- Built within 1500 m of the middle, on a raster of one metre: a parked car
  stands on no house, water, track or mapped footway, and nobody walks through a
  house or a parked car.
- Below the surface nothing is built.

No unit test covers it yet.
