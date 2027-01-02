# `region/shares.ts`

## Purpose

A place near a border is a bit of both sides. This module holds that as shares
and draws one kind from them, for `climate.ts` and `building-region.ts`.

## Public API

- `Share<Kind>`: a `kind` and its `share`, above 0 and at most 1.
- `sharesOf(parts)`: the kinds with a part above 0, in the given order, scaled
  to add up to 1. At least one part has to be above 0.
- `pickShare(shares, roll)`: the kind a roll in [0, 1) falls on. The shares must
  not be empty.
- `rollOfPlace(at, salt)`: a roll for a place, rounded to 1 m; each question
  takes a `salt` of its own, or its answers go together.

None throws. Only `Share` leaves the package.

## Invariants & assumptions

- Nothing is random: the same place and salt give the same roll on every
  device.

## Examples

```ts
pickShare(
  sharesOf([
    ["desert", 1],
    ["steppe", 3],
  ]),
  0.3,
); // "steppe"
```

## Tests

`climate.test.ts` and `building-region.test.ts`: the sum, the picks' frequency
and the same answer at every visit.
