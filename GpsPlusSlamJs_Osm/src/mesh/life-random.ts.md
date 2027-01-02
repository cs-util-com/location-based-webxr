# `life-random.ts`

## Purpose

The numbers behind everything guessed about what moves.

## Public API

- `lifeRandom(seed, salt?)`: 0 to 1, the same on every device. Another salt gives an unrelated number.
- `seedOfId(id)`: the seed of a mapped feature, below `LIFE_SEEDS`, so it is exact in a `Float32Array`.
- `gridPlaces(box, frame, stepM) -> { at, seed }[]`: places about `stepM` apart, each moved a little.

## Invariants & assumptions

- The grid is counted from the Earth's own zero, never from the scene's origin: a place has the same seed wherever the map was opened.
- Nothing throws. `stepM` must be over 0; that is not checked.

## Example

`gridPlaces(box, frame, 95).filter(({ seed }) => lifeRandom(seed, 3) < 0.5)`

## Tests

`life-random.test.ts`: range and spread, unrelated salts, the same places from two origins.
