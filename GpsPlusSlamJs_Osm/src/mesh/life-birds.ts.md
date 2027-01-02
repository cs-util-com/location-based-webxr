# `life-birds.ts`

## Purpose

Where a city's birds are: flocks over water, squares and parks, groups that swim, rows that follow a canal, single ones on a bank.

## Public API

- `buildBirds(features, { ground, climate, roadLiftM }) -> { birds, paths }`.
  - `birds.flocks`, `FLOCK_FIELDS` numbers each. A flock with perches sits on the ground most of the time. One with radius 0 never flies.
  - `birds.perches` (`PERCH_FIELDS`), `birds.groups` (`BIRD_GROUP_FIELDS`).
  - `paths`: the rows of ducks, kind `DUCK_ROW`.
- `flightOver(ground, place, radii, highestM)`: the widest circle birds can fly there and its height, or undefined.

## Invariants & assumptions

- No bird flies through a house: a flock's circle clears every roof and bridge in it by 4 m, and a flock that flies up from the ground has no house in its circle at all.
- Nobody sits in a house, on a road, on rails or in water. Swimmers have water all round them.
- Trees are not asked: a flock that flies up from under trees passes through their crowns. Over land it circles at 13 m or more.
- The same places at every visit, by the ids of areas and by an Earth-fixed grid.

## Tests

`life-birds.test.ts`: every kind of place, roofs, narrow squares, banks, the same twice and from another origin.
