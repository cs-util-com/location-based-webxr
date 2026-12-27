# `allocate/draws.ts`

## Purpose

Random numbers that follow from a seed, a kind and a field alone. Two devices
with the same three get the same numbers, whatever they loaded before.

## Public API

- `rowFor(seed, kind, field): Draw`: the row of a kind in a field.
- `rowOfText(text): Draw`: the row that starts at any text, for an app that
  names its rows itself.
- `Draw`: a function that gives the next number, `0 <= n < 1`.

`rowFor` throws a `URIError` for a kind or a field with half of a surrogate
pair, which `checkRules` refuses in the name of a kind. The others never throw.

## Invariants & assumptions

- The first number of a row decides whether the kind wants the field. All that
  follow belong to the search for the spot.
- Only whole 32-bit steps, no `Math.random` and no `Math.sin`: every browser
  computes the same bits.
- Changing the text or the steps moves every place of every app. The first
  numbers are pinned in the test.
- Not for secrets: a row can be guessed from its first number.

## Examples

```ts
const row = rowFor(7, "kiosk", "8a1f8d7a49a7fff");
if (row() < 0.25) {
  // the kiosk wants this field
}
```

## Tests

`draws.test.ts`: pinned first numbers, names that must not run together or
cannot be written, and how even the first numbers of many fields are.
