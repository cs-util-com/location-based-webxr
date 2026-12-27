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
- The loudness never passes 1. The browser's direction filter still raises one ear; the room for that is in `voice-sound.ts`.
- Within `closeM` the angles fade out: there a hand's movement flips front and back, and the voice would flicker.
- The cutoff has a floor of 800 Hz, since a phone's own speaker plays little below that.

## Example

```ts
const { gain, cutoffHz } = hearingOf(soundSettingOf(location.search), spot);
```

## The sweep

Rendered in Chromium with `OfflineAudioContext`, one value changed at a time, with synthetic noise that falls off above 500 Hz (the three settings checked again with 1500 Hz: every level within 2.5 dB, and the differences between front and behind within 2 dB). Level in dB, both ears together; "tone" is the energy above 2 kHz against the energy below it.

- Chosen, in plain numbers
  - `a`, the baseline: full loudness up to 1 m, then half at twice the distance; a quarter of it from 120 degrees behind on; nothing else. Equals the browser's own panner with its cone within 0.1 dB, for the same peak of the recording.
  - `b`, the default: full loudness up to 0.5 m, then half at twice the distance; from 150 degrees behind on a fifth of the loudness and cut at 1500 Hz; turned away by 120 degrees half the loudness and cut at 2000 Hz; the far ear loses up to 60 % of the panning range.
  - `c`: falls off faster (exponent 1.2); behind 15 % and 1000 Hz; turned away 35 % and 1200 Hz; the far ear up to 80 %.
- Level at 0.5, 1, 2 and 4 m
  - in front: `a` -13, -13, -19, -25; `b` -13, -19, -25, -31; `c` -13, -20, -27, -35
  - at the side: `a` -18, -18, -24, -30; `b` -18, -24, -30, -36; `c` -18, -25, -32, -40
  - behind: `a` -25, -25, -31, -37; `b` -28, -34, -40, -46; `c` -31, -38, -45, -52
- Tone, the same at every distance
  - in front -8.7 in all three
  - at the side: `a` -8.7, `b` -9.7, `c` -10.2
  - behind: `a` -8.7, `b` -18.4, `c` -24.2
- The listener turns on the spot at 1.5 m, by 0, 90 and 180 degrees
  - level: `a` -17, -16, -18; `b` -23, -26, -30; `c` -24, -30, -35
  - tone: `a` -8.7, -10.6, -11.8; `b` -8.7, -13.5, -17.2; `c` -8.7, -15.6, -22.9
  - the far ear at 90 degrees loses 2.0 (`a`), 10.5 (`b`), 17.7 (`c`)
- The highest peak, where 1 is full scale and more is cut off
  - It is not reached face to face but at 0.5 m or closer with the listener turned by 15 to 75 degrees: the browser's direction filter raises the near ear, and the panning adds a part of the other ear to it.
  - `voice-sound.ts` brings the recording to 0.65. Without anything more, the highest peak at 0.5 m with the listener turned by 0 to 60 degrees is, for `a`, `b` and `c`
    - low noise: 0.84, 0.89, 0.93
    - an "a" at 120 Hz: 0.73, 0.67, 0.69; sung at 220 Hz: 0.77, 0.70, 0.73
    - hiss: 0.85, 0.84, 0.83; clicks: 0.67, 0.66, 0.67
    - white noise, the highest of three: 1.45, 1.43, 1.47
    - an "a" whose tops the microphone cut off: 1.37, 1.53, 1.58
    - white noise cut to its sign: 1.98, 1.99, 1.99
    - the worst sound there can be, the sum over the graph's answer to one click: 3.3, 3.4, 3.4
  - So the tops above 0.9 are bent, and no sound passes 0.98. Every sound above that stayed below 0.9 is unchanged; low noise in `c` goes from 0.930 to 0.928.
  - The directions stay. Front against behind, and what the far ear loses at 90 degrees, before and after the bend
    - at 1 m and at 0.5 m, low noise, white noise and the "a": the same to 0.01 dB in every setting. In `b` the far ear loses 10.42, 17.31 and 9.44 dB at both distances. Face to face white noise reaches only 0.81; it goes over 0.9 once the listener turns.
    - at 0.5 m, the "a" with cut tops, which the bend does reach, in `b`: behind 14.71 and 14.66, far ear 10.05 and 9.99.
  - What else was measured
    - A lower peak for every recording bends nothing, but white noise needs 0.44 (3.4 dB quieter for every voice), the cut "a" 0.41, noise cut to its sign 0.32, and only 0.18 is safe for any sound.
    - The browser's compressor as a limiter (ratio 20, attack 0, release 50 ms) keeps no promise: noise cut to its sign reaches 1.03 with the threshold at -1.5 dB and 1.09 at -0.9 dB. At -3 dB all stay below 0.9, but it then turns ordinary low noise down as well, delays the sound by 6 ms, and lowers both ears together: at -1.5 dB the far ear of the cut "a" at 0.5 m loses 7.7 dB instead of 10.
    - Where the bend begins, from 0.7 to 0.95, changes no peak that matters. From 0.5 on it bends ordinary sound: 48 dB below the sound itself for low noise.
    - Oversampling the bend lets white noise through to 1.14.
  - What the bend does not do: it adds as much error to white noise as a hard cut at full scale (36 and 38 dB below the sound). It rounds the corner of the cut and makes the result the same on every phone.
  - What would reverse this: bright voices that sound rough on a phone speak for the compressor at -3 dB; a phone that is loud enough at a peak of 0.44 makes the bend needless for all but cut recordings.
- What would reverse a choice in `b`
  - `side`: 0.3 leaves the far ear only 7 dB down, close to what the browser does alone; 0.9 takes 22 dB, 1 silences it. That is why `c` stops at 0.8.
  - `behind.hz`: from 3000 on the tone changes by only 3 dB and the back is hardly duller; at 1000 it is 15 dB.
  - `behind.gain`: 0.5 is only 7 dB quieter behind, less than the baseline.
  - `away.hz`: from 5000 on turning away is no duller than in the baseline.
  - `away.toDeg`: 180 leaves only 2 dB at 90 degrees; 90 makes that 6 dB, but turning further then changes nothing.
  - `nearestM`: 0.7 is 3 dB louder from 0.7 m on, but leaves only 3 of the 6 dB between 0.5 and 1 m. Take it if `b` is too quiet on a phone.
  - `falloff`: 1.6 loses another 11 dB at 4 m; a voice behind the figure is then lost.
- Quiet parts are not lifted: at the same peak that gains only 1.5 dB.
- These are measurements, not a verdict: which setting is best only ears on a phone can say.

## Tests

- `hearing.test.ts` - the settings, the address, behind, turned away, distance.
- `hearing.property.test.ts` - finite, within bounds and monotonic for any setting and spot.
- `playwright-tests/voice-in-place.spec.js` - what of it reaches the ears.
