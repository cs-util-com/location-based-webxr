# `positive-mod.ts`

## Purpose

The framework's one positive modulo: `v` reduced into [0, m). JavaScript's
`%` keeps the dividend's sign, so periodic lattices (the cloud layer, the
cloud hex tiling, the hash noise's periodic form), the painted ground's
plane offset and the tracker's capture slots each need the double-mod form.
They call this one instead of writing it out.

## Public API

- `positiveMod(v, m)`: `((v % m) + m) % m`, in [0, m) for a positive,
  finite `m`.

## Invariants & assumptions

- `m` must be positive and finite; the function does not check it (it sits
  in per-cell and per-pixel loops). A zero or non-finite `m` gives NaN.
- For integer `v` and `m` the result is exact.
- A tiny negative `v` can round to `m` in the inner sum; the outer `%` then
  folds it to 0, so the result never equals `m`.
- A one-liner: the shared-helper rule allows one per package, and the
  duplicate-helpers guard holds it to that (`perPackage`). Bearings keep
  their own `normalizeBearingDeg`, whose early return avoids a false full
  turn.

## Examples

```ts
positiveMod(-1, 8); // 7
positiveMod(-5, 64); // 59
```

## Tests

- `positive-mod.test.ts`: negatives wrap; a tiny negative value stays
  below m.
- `positive-mod.property.test.ts`: the result stays in [0, m) for any
  finite `v`; exact on integers.
