# hearing.ts

## Purpose

How loud and how bright a voice is heard, from three things: the distance, how far behind the speaker the ears are, and how far the listener has turned away. Pure arithmetic; `voice-sound.ts` builds the sound from it.

## Public API

- `SOUND_SETTINGS` - `a`, `b`, `c`; see "The sweep".
- `soundSettingOf(search) -> SoundSetting` - the one `?sound=` names; `b` for none and for an unknown name.
- `hearingOf(setting, { distanceM, offVoiceDeg, turnedDeg }) -> { gain, cutoffHz }` - `gain` is 0 to 1, `cutoffHz` belongs to a low-pass filter. Finite at a distance of 0. Never throws.
- `closeness(setting, distanceM)` - 0 inside the figure, 1 from `closeM` on.
- `OPEN_HZ` - the cutoff that takes nothing away.

## Invariants & assumptions

- More distance, a larger angle behind and a larger angle away never make the voice louder or brighter.
- The loudness never passes 1, so a recording brought to full scale is not cut off.
- Within `closeM` the angles fade out: there a hand's movement flips front and back, and the voice would flicker.
- The cutoff has a floor of 800 Hz, since a phone's own speaker plays little below that.

## Example

```ts
const { gain, cutoffHz } = hearingOf(soundSettingOf(location.search), spot);
```

## The sweep

Rendered in Chromium with `OfflineAudioContext`, one value changed at a time, with synthetic noise that falls off above 500 Hz (the three settings checked again with 1500 Hz: every level within 2.5 dB, and the differences between front and behind within 2 dB). Level in dB, both ears together; "tone" is the energy above 2 kHz against the energy below it.

- Chosen, in plain numbers
  - `a`, the baseline: full loudness up to 1 m, then half at twice the distance; a quarter of it from 120 degrees behind on; nothing else. Equals the browser's own panner with its cone within 0.1 dB.
  - `b`, the default: full loudness up to 0.5 m, then half at twice the distance; from 150 degrees behind on a fifth of the loudness and cut at 1500 Hz; turned away by 120 degrees half the loudness and cut at 2000 Hz; the far ear loses up to 60 % of the panning range.
  - `c`: falls off faster (exponent 1.2); behind 15 % and 1000 Hz; turned away 35 % and 1200 Hz; the far ear up to 80 %.
- Level at 0.5, 1, 2 and 4 m
  - in front: `a` -10, -10, -16, -22; `b` -10, -16, -22, -28; `c` -10, -17, -25, -32
  - at the side: `a` -15, -15, -21, -27; `b` -15, -21, -27, -33; `c` -15, -22, -30, -37
  - behind: `a` -22, -22, -28, -34; `b` -25, -31, -37, -43; `c` -28, -35, -42, -49
- Tone, the same at every distance
  - in front -8.7 in all three
  - at the side: `a` -8.7, `b` -9.7, `c` -10.2
  - behind: `a` -8.7, `b` -18.4, `c` -24.2
- The listener turns on the spot at 1.5 m, by 0, 90 and 180 degrees
  - level: `a` -14, -13, -15; `b` -20, -24, -27; `c` -22, -27, -33
  - tone: `a` -8.7, -10.6, -11.8; `b` -8.7, -13.5, -17.2; `c` -8.7, -15.6, -22.9
  - the far ear at 90 degrees loses 2.0 (`a`), 10.5 (`b`), 17.7 (`c`)
- What would reverse a choice in `b`
  - `side`: 0.3 leaves the far ear only 7 dB down, close to what the browser does alone; 0.9 takes 22 dB, 1 silences it. That is why `c` stops at 0.8.
  - `behind.hz`: from 3000 on the tone changes by only 3 dB and the back is hardly duller; at 1000 it is 15 dB.
  - `behind.gain`: 0.5 is only 7 dB quieter behind, less than the baseline.
  - `away.hz`: from 5000 on turning away is no duller than in the baseline.
  - `away.toDeg`: 180 leaves only 2 dB at 90 degrees; 90 makes that 6 dB, but turning further then changes nothing.
  - `nearestM`: 0.7 is 3 dB louder from 0.7 m on, but leaves only 3 of the 6 dB between 0.5 and 1 m. Take it if `b` is too quiet on a phone.
  - `falloff`: 1.6 loses another 11 dB at 4 m; a voice behind the figure is then lost.
- Tried and left out: lifting the quiet parts of the voice. At the same highest peak it gained only 1.5 dB on a speech-like signal.
- These are measurements, not a verdict: which setting is best only ears on a phone can say.

## Tests

- `hearing.test.ts` - the settings, the address, behind, turned away, distance.
- `hearing.property.test.ts` - finite, within bounds and monotonic for any setting and spot.
- `playwright-tests/voice-in-place.spec.js` - what of it reaches the ears.
