# finish.ts

## Purpose

What follows the change of pitch and size: roughness, a trembling loudness, the common loudness and a limiter. All of it works in place.

## Public API

- `roughen(x, rate, stretches, factor, amount)` - `stretches` are the marks of the recording, `factor` what its pitch was multiplied by.
- `tremble(x, rate, amount)` - 5.2 times a second.
- `level(x, rate)` - to `LOUDNESS` (-18 LUFS), no sample beyond 0.9.
- `loudnessOf(x, rate)` - LUFS after ITU-R BS.1770; `-Infinity` for silence.

None of them throws.

## Invariants & assumptions

- The roughness is a flutter at a whole fraction of the voice's pitch, near 70 Hz, in the voiced stretches only: consonants stay clean.
- Never more than 30 dB are added: a silent recording must not roar.
- The limiter turns down 4 ms ahead, so a peak is not cut off. It takes some loudness away, so `level` measures a second time.

## Example

```ts
roughen(x, rate, pitch.stretches, 2 ** (semitones / 12), 0.65);
level(x, rate);
```

## Tests

- Through `render-voice.test.ts`.
