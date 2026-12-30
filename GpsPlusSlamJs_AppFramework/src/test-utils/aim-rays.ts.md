# aim-rays.ts

## Purpose

Test-only: made-up rays with known errors, aimed at one mark from places on a level arc around it.

## Public API

- `raysOnArc(options?)` gives `count` (3) rays `{ origin, direction }` at `mark`, each `fromM` (5) away, over `arcDeg` (60). `aimDeg` and `positionM` are the errors per axis; they need `random`, and without one the rays are exact.
- `bellCurve(seed)` gives such a `random`, repeatable per seed.
- `turnedBy(direction, rightDeg, upDeg)` turns one direction, to make a single ray miss.

## Invariants & assumptions

- `count` is at least 2. Lengths in metres, y up.

## Example

```ts
const rays = raysOnArc({ count: 4, aimDeg: 0.3, random: bellCurve(7) });
```

## Tests

Used by `utils/measured-point.test.ts` and by the measuring tests of the Recorder; exact rays meeting exactly in the mark is asserted there.
