# `mesh/water-banks.ts`

## Purpose

Where the water ends at land, and how far a point is from there: what foam and
the calm at a bank hang on.

## Public API

- `SHORE_REACH_M` - 24 (public of the package): the largest distance told.
- `new WaterBanks()` (inside `mesh/`)
  - `add(a, b, isLandEast)` - a straight end of the water, in ENU metres.
  - `distanceM(x, y)` - metres to the nearest bank, at most `SHORE_REACH_M`.

No error modes. An end of no length is left out.

## Invariants & assumptions

- **A gap under 30 cm between two waters is no bank.** Neighbouring pieces of a
  river do not always share their nodes; in Hamburg two lie 4.5 cm apart over 16 m.
  Asked on the land's side only, so the two banks of a ditch stay. A bank beside
  other water is asked in pieces of 4 m, so a long edge keeps the part that is one.
- A wall in the water thinner than 30 cm has no foam.
- `add` after `distanceM` is allowed and sorts all again.
- **An end that runs exactly along a line of equal y is not reported** by
  `water-surface.ts`, which looks along such lines. Mapped banks do not.

## Example

```ts
const banks = new WaterBanks();
banks.add({ x: 0, y: -40 }, { x: 0, y: 40 }, true);
banks.distanceM(-7, 3); // 7
```

## Tests

- `water-banks.test.ts` - the distance and its reach, a narrow gap at seven angles,
  a gap along a part of an edge, a ditch.
- `water-banks.property.test.ts` - the same as asking every bank.
