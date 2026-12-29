# spacing.ts

## Purpose

Helpers of code that plans along a walk: the pieces of a walk
(`ar/walk-windows.ts`) and the Tour Viewer's splat trainer. The QR modules take
`distance` from here too.

## Public API

- `distance(a, b)`: the Euclidean distance between two `Vector3` points,
  in the points' unit (metres).
- `requirePositive(name, value)`: returns nothing for a positive finite
  number; throws a `RangeError` whose message names `name` and the value
  for NaN, zero, a negative number or an infinity.
- `evenlySpaced(items, max)`: at most `max` of `items` in their order, the
  first and the last among them, the steps between kept ones differing by
  at most one; all of them when they fit, the first alone for a `max` of
  1 (a fraction is rounded down). RangeError for a `max` below 1 or NaN.

## Invariants and assumptions

- All are pure; only `evenlySpaced` allocates.
- `requirePositive` is written as `!(value > 0)` so that NaN is refused too.
- Deep-imported, never through the `utils` barrel.

## Examples

```ts
distance([0, 0, 0], [3, 4, 0]); // 5
requirePositive('windowM', Number.NaN); // RangeError: windowM must be ...
evenlySpaced([0, 1, 2, 3, 4], 3); // [0, 2, 4]
```

## Tests

`spacing.test.ts`, and through the callers: the thinning tests of
`walk-windows.test.ts` and its property test.
