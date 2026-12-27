# `survey-points/survey-point-codes.ts`

## Purpose

Says which boundary points have a physical mark, and gives the app's own texts about a mark and its accuracy.

## Public API

- `classifyMark(code | undefined) -> 'mark' | 'none' | 'unknown'`
  - `mark`: 1000 to 5999, the kinds of physical marks.
  - `none`: 9500, or no code at all.
  - `unknown`: every other code, above all 9998 (not to be told from the sources).
- `markKindText(code) -> string`: 1100 to 1199 "Boundary stone", 1200 to 1299 "Pipe", 1300 to 1399 "Bolt or nail", else "Boundary mark".
- `accuracyText(code | undefined) -> string | null`: "surveyed to 3 cm", or null for a missing or unlisted class.

None of them throws.

## Invariants and assumptions

- Only `mark` is shown. A symbol for an `unknown` point would count as "not found" although nobody knows whether a mark exists.
- The bounds are those the official accuracy classes state, as a standard deviation.
- Code lists: `AX_Marke` and `AX_Genauigkeitsstufe_Punktort` of the GDI-DE Registry.

## Example

```ts
classifyMark(1110); // 'mark'
markKindText(1110); // 'Boundary stone'
accuracyText(2100); // 'surveyed to 3 cm'
```

## Tests

- `survey-point-codes.test.ts`: the range ends, the codes without a mark, every accuracy class.
