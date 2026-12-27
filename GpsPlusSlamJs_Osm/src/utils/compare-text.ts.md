# `utils/compare-text.ts`

## Purpose

One order for ids and keys wherever an answer has to be the same on every
device. `localeCompare` follows the language of the device, and a comparison
that never gives 0 is no order `sort` can rely on.

## Public API

- `compareText(a, b): number`: -1, 0 or 1, by code unit. Never throws.

## Invariants & assumptions

- `compareText(a, b)` is the negative of `compareText(b, a)`.

## Examples

```ts
ids.sort(compareText);
```

## Tests

`compare-text.test.ts`: equal texts, both directions, capitals and umlauts.
