# voice-sound.ts

## Purpose

Where the speaker stands, how the voice sounds from there while both speaker and listener move, and the tone that tells whether a phone plays stereo.

## Public API

- `placeOf(pose) -> { position, facing }` - `facing` is level and one metre long.
- `spotOf(voice, ears) -> { distanceM, offVoiceDeg, turnedDeg, towards }` - `towards` is the way to the voice in the ears' own directions.
- `playVoice(context, sound, setting, voice, ears) -> PlayingVoice | null` - `null` when the recording is silent. It loops with a pause of 1.5 s.
  - `move(voice, ears)` - every frame.
  - `seconds()` - how far into the recording the sound now heard is; past its end during the pause.
  - `loudness()`, `stop()`.
- `createVoiceBus(context) -> { input, output }` - where voices come together: it bends the loudest tops. One for all voices that play at once.
- `createVoiceSpot(context, setting, voice, ears) -> { input, output, move }` - one voice at one place, without a recording: whoever plays the recording connects it to `input`.
- `outputDelayS(context)` - how much later than the graph the ear hears it, seconds, at most 1; 0 when the browser does not say. Some browsers name a delay that no loudspeaker has. Whoever waits for a sound and whoever asks what is heard must believe the same number, so this is the only place that reads it.
- `PEAK`, `SILENCE` - the peak every recording is raised to, and the one below which it holds no sound.
- `playSweep(context) -> Promise` - one tone of 1.5 s from the left ear to the right, wherever the head turns; resolves 0.3 s after it, by the page's clock, also when the sound output never runs.

## Invariants & assumptions

- A speaker holds the phone in front of the face, so the voice faces where the camera looks. For a phone held flat the direction its top points to takes over.
- The order is: recording, low-pass, loudness, the browser's direction filter (HRTF), left and right, the bend of the loudest tops. Distance and angles come from `hearing.ts` alone; the browser's own cone and distance falloff are off.
- The browser's direction filter alone is made for headphones. The low-pass, the loudness and the panning also work on a phone's own speakers.
- The voice is placed around ears that stay at the origin, so one direction says it all; the browser eases a new direction in by itself.
- A frame's change is spread over 30 ms, or it would crackle.
- `seconds()` subtracts the output's delay where the browser tells it, so that the king moves with what is heard.
- Every recording is raised to the same peak, since it is made without automatic gain. The peak is 0.65, not full scale, as the direction filter and the panning raise the near ear (`hearing.ts.md`).
- No sound reaches full scale. Up to 0.9 each ear is left as it is; above that the tops are bent towards 0.98, since a bright recording, or one the microphone cut off, is raised beyond full scale. The bend works on each ear alone, sample by sample: it cannot overshoot and adds no delay.
- The decoded sound is held by the audio graph, outside a store: only this module reads it, and it ends with the recording.

## Example

```ts
const voice = playVoice(context, sound, setting, placeOf(poseAt(0)), phone);
voice?.move(placeOf(poseAt(voice.seconds())), phone); // every frame
voice?.stop();
```

## Tests

- `voice-sound.test.ts` - place and direction for tilted and turned phones, what each move sets, the loop and its clock, the equal loudness, the bend, silence, the tone.
- `playwright-tests/voice-in-place.spec.js` - rendered in Chromium: behind and in front, near and far, the listener turned by 90 degrees; bright and cut-off sounds stay below full scale at 0.5 m.
- How to choose numbers: the sweep in `hearing.ts.md`.
