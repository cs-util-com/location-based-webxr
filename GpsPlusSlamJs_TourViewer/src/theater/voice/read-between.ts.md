# read-between.ts

## Purpose

Reads a sound at places between its samples, and thinned out without the false tones that skipping samples makes. `pitch.ts` works on such a thinned copy.

## Public API

- `readBetween(x, speed) -> (at) => value` - for a reader that goes `speed` samples a step; above 1, tones too high for that are taken out. Never throws; outside of `x` there is silence.

## Invariants & assumptions

- A sinc under a Hann window, 10 samples to each side at normal speed. The place between two samples is rounded to 1/1024.

## Example

```ts
const read = readBetween(samples, 4);
const thin = Float32Array.from({ length: samples.length >> 2 }, (_, n) =>
  read(4 * n),
);
```

## Tests

- Through `pitch.test.ts`: a false tone would be found as a pitch.
