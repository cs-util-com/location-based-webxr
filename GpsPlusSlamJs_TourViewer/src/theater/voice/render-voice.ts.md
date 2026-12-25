# render-voice.ts

## Purpose

From a recording to a character's voice.

## Public API

- `calmed(samples, rate)` - a copy without rumble, a constant part, or values that are no numbers. Never throws.
- `renderVoice(calm, rate, pitch, settings, goOn?) -> Promise<Float32Array | null>` - `null` when `goOn` said no. Rejects only when the library cannot be loaded.

## Invariants & assumptions

- The recording is never written to.
- The result has exactly the recording's length and every sound at its moment: the figure's mouth and the other voices follow the recording.
- Unchanged settings are not looked at here: `voice-workshop.ts` gives the recording itself.
- Measured on made speech (vowels, hisses, a burst, pauses) of 90, 120, 160, 200 and 250 Hz at 48 kHz, over 8 pitches from -8 to 12 and 6 sizes from -6 to 7. The last four also with rough and tremble at 0 and 1:
  - pitch: at most 0.56 % off
  - resonances: 0.36 semitones off in the mean, 0.8 for nine of ten, 4.9 at worst (a high voice made 8 semitones lower and small)
  - onsets of hisses and bursts: moved by at most 1.0 ms
  - loudest pause: -69 dB
  - largest sample: 0.90
  - length: equal; no sample that is no number

## Example

```ts
const calm = calmed(samples, rate);
const out = await renderVoice(calm, rate, findPitch(calm, rate), settings);
```

## Tests

- `render-voice.test.ts` - the corners of the ranges, roughness and tremble, odd recordings. Made speech and the rulers are in `test-support/`.
