# `measuring/measure-format.ts`

## Purpose

Writes lengths, errors and areas the same way on the marks, the cards and in the summary.

## Public API

- `formatLength(metres)`: whole centimetres below 10 m, then decimetres.
- `aboutError(metres)`: "about ± 4 cm", rounded up; from 1 m on "more than 1 m off".
- `formatArea(m2)`: two decimals.
- `capital(text)`: the first letter in upper case.

## Invariants and assumptions

- Finite, non-negative input. The rounding of lengths is the shared `formatDistance` of the framework.

## Example

```ts
formatLength(3.4249); // "3.42 m"
```

## Tests

`measure-format.test.ts`.
