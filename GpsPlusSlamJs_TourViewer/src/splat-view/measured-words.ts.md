# measured-words.ts

## Purpose

What stands on a measured line or area over a splat, in the Recorder's words.

## Public API

- `segmentText(segment) -> string` - `1.87 m ± 3 cm`; `? 1.87 m` where the
  length is uncertain, because nobody knows how far it is off.
- `areaText(m2) -> string` - `0.27 m²`.

## Invariants & assumptions

- Two decimals below 10 m, one from there on. An error is rounded up, in
  centimetres below 1 m and in steps of 0.1 m from there on.
- The same rules as the Recorder's `src/measuring/measure-format.ts`, whose code
  this app cannot import. Change both together.
- The input was checked by `package-measurements.ts`.

## Example

```ts
segmentText({ fromId: "a", toId: "b", lengthM: 1.87, errorM: 0.03 }); // "1.87 m ± 3 cm"
```

## Tests

`measured-words.test.ts`.
