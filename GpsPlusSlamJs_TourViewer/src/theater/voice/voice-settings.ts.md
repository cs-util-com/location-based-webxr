# voice-settings.ts

## Purpose

How a character's voice differs from the recorded one: the settings, their ranges, the ready voices, and the reader for stored values.

## Public API

- `VoiceSettings` - `pitch` and `size` in semitones, `rough` and `tremble` from 0 to 1, `sizeTouched`.
- `VOICE_RANGES` - pitch -8 to 12, size -6 to 7.
- `UNCHANGED`, `READY_VOICES` (`id`, `name`, `settings`).
- `soundsLike(a, b)`, `isUnchanged(settings)` - `sizeTouched` is not heard and does not count.
- `readyVoiceOf(settings) -> id | null`.
- `withPitch`, `withSize`, `withRough` `(settings, value) -> settings` - a value beyond the range is moved to its end, `NaN` changes nothing.
- `voiceSettingsIn(value, leftOut) -> settings` - never throws. `leftOut(name)` hears each part that is broken or beyond its range; `"voice"` when nothing can be read. A missing value is the unchanged voice and is not reported.

- `WishedVoice` - the settings and the way in which the voice is made, `A` or `B` (`stretch.ts`); `B` unless given. The way is never stored: the type of what a scene holds refuses it. `soundsLike` tells two ways apart, `isUnchanged` does not.

## Invariants & assumptions

- The size goes along with the pitch by half, from where it is, until the person sets the size. Moved to the end of its range and back, the pitch finds the same size again: half of the pitch's range fits into the size's.
- A stored value beyond the range is left out and not moved: it was written by something else.
- `tremble` has no setter: only the ready voice "Old" uses it.

## Example

```ts
const settings = voiceSettingsIn(stored.voice, (what) => warnings.push(what));
const higher = withPitch(settings, 6);
```

## Tests

- `voice-settings.test.ts`, `voice-settings.property.test.ts`.
