# `life-paths.ts`

## Purpose

The ways that something travels: mapped lines joined where one goes on into the next, with a point every few metres.

## Public API

- `joinedPaths(pieces, { maxTurnRad, maxLengthM }) -> PathRun[][]`: each piece is used once, the straightest neighbour first. A one-way piece is never run against its line.
- `lifePaths(runs, travel) -> LifePath[]`: points every `PATH_STEP_M`, cut where `isOpen` says no. What is left under `minM` is dropped.
- `LifePath`: `kind`, `points` (`LIFE_PATH_FIELDS` numbers each: east, up, minus north, side, lanes), `bothWays`, `perKm`, `speed`, `stops`, `seed`.

## Invariants & assumptions

- The map says where, never how many: the caller guesses the numbers.
- Plain data: a path crosses a worker boundary.
- A piece needs two points, no two alike in a row; that is not checked.

## Tests

`life-paths.test.ts`: joining, turns, one-way, lengths, heights, cuts, stops.
