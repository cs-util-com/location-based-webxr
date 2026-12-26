# voice-loudness.ts

## Purpose

How loud a recorded voice is from moment to moment, and which picture of the mouth goes with it. A voice is measured against itself, so a soft speaker's figure opens its mouth as wide as a loud one's.

## Public API

- `measureVoice({ samples, rate }) -> MeasuredVoice | null` - `null` for a recording without any sound. Never throws.
  - `gain` - brings its highest peak to `PEAK` of `voice-sound.ts`.
  - `at(t)` - 0 to 1 at `t` seconds; 0 outside of the recording.
- `mouthOf(loudness) -> Mouth` - `idle`, `talk-a` (half open) or `talk-b` (wide open).

- `STEP_S`, `HALF_OPEN` - for who draws the loudness (`sound-shape.ts`).

## Invariants & assumptions

- Loudness is the mean power of steps of 40 ms, as a part of the voice's own loud steps (the 95th percentile). One shout does not close the mouth for the rest of the take.
- The hum of a quiet room moves no mouth: loud steps below 0.02 of full scale count as a voice only when they are at least three times the quiet ones (the 10th percentile).
- The mouth is half open from 0.15 and wide open from 0.6. Both are choices.
- The tests hold for voices with a peak from 0.02 to 1.

## Example

```ts
const voice = measureVoice(sound);
const picture = mouthOf(voice?.at(1.2) ?? 0);
```

## Tests

- `voice-loudness.test.ts` - loud and soft voices alike, pauses, a bump louder than the voice, room noise, one long note, silence. Synthetic tones only.
