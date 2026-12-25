# stretch.ts

## Purpose

Changes the pitch and the resonances of a whole recording with [Signalsmith Stretch](https://signalsmith-audio.co.uk/code/stretch/) (npm `signalsmith-stretch`, MIT), faster than it plays and without an audio graph.

## Public API

- `stretchVoice(x, rate, { pitch, size }, voiceHz, goOn?) -> Promise<Float32Array | null>` - as long as `x`, nothing earlier or later. `voiceHz` of 0 lets the library guess. `goOn` is asked every 2.7 s of sound at 48 kHz; `null` when it said no. Rejects when the library cannot be loaded; the next call tries again.

## Invariants & assumptions

- **The library hands its engine only to an audio worklet.** So it is loaded with stand-ins for `AudioWorkletProcessor`, `registerProcessor` and `sampleRate`, which are gone afterwards. This and the names of the engine's functions are not documented by the library: look at both when it is updated.
- **`FORMANT_BASE` = 0.5: the library is told half of the voice's pitch.** To find the resonances it smooths the spectrum over about twice the pitch it is told; with the whole pitch it smooths the resonances themselves away. How far the first two resonances were from where they should be, in semitones, mean (largest), on made vowels a and e of 90, 120, 160, 200 and 250 Hz, over 8 pitches from -8 to 12 and 6 sizes from -6 to 7:
  - 0, the library guesses: 2.0 (20)
  - 0.25 of the pitch: 0.45
  - 0.5: 0.36 (4.9)
  - 0.75: 0.57
  - 1: 0.94 (7.4)
  - 1.5: 1.8; 2: 2.7
  - On a second set (100, 140, 180, 220 and 250 Hz, vowels a, e and i) it is flat between 0.3 and 0.6, also with resonances 2.5 times as wide. The ruler itself is at most 0.4 off.
- `TONALITY_HZ` = 8000: overtones above are moved by a distance, not a factor. For the resonances, 8000, 12000, 16000 and none measure the same; 4000 and 6000 are worse.
- There is one engine for all calls; they wait for each other.

## Example

```ts
const out = await stretchVoice(samples, 48000, { pitch: 6, size: 3 }, 120);
```

## Tests

- `stretch.test.ts` - the stand-ins. The sound is measured in `render-voice.test.ts`.
