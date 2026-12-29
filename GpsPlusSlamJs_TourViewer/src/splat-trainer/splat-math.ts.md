# splat-math.ts

## Purpose

The rounding of the numbers a saved splat file carries, shared by
`walked-line.ts` and `save-package.ts`. The planning helpers are the
framework's (`utils/spacing`).

## Public API

- `toHundredth(value)`: rounded to two decimals; never -0. NaN and infinities
  stay what they are.

## Invariants and assumptions

- Pure.

## Examples

```ts
toHundredth(1.234); // 1.23
```

## Tests

Through its callers: `walked-line.test.ts` and `save-package.test.ts`.
