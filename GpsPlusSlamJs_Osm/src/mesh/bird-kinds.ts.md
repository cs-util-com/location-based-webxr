# `bird-kinds.ts`

## Purpose

Which birds live where, by the climate and by what is under them.

## Public API

- `BIRDS`: the kinds. Their order is the number each has in the buffers and in the page's tables.
- `BirdHabitat`: over water, afloat, at sea, on a bank, a square, a park, the sky.
- `birdOf(habitat, climate, seed) -> Bird | undefined`: the same for the same seed. Undefined: no bird here.

## Invariants & assumptions

- A few kinds everybody knows, not a field guide: gulls and ducks where it is cool, terns and egrets where it is warm, soaring birds of prey over hot cities, few birds at the poles.
- The shares are guesses. They are not taken from counts.

## Tests

`bird-kinds.test.ts`: warm and cool water differ, every climate has birds, the same twice.
