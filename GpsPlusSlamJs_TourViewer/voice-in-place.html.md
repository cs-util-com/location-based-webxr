# voice-in-place.html

## Purpose

A small AR page to judge one thing by ear: does a recorded voice sound as if it comes from the place where it was spoken, and can one hear which way the speaker faced and moved? It measures and stores nothing. It is a build entry linked from nothing (served at `/tour/voice-in-place.html` on the site).

## What it does

- "Start AR" asks for the microphone, then starts AR.
- In AR, one button: "Record voice", then "Done". The voice plays at once from a king who stands where the phone was and moves as it did, again and again with a short pause, until "Record again" or the end of AR.
- The king is seen from every side: a face in front, a blue cloak behind. Rings before his mouth widen to the side he speaks to and light up with the voice.
- Behind him the voice is quieter and duller, and also when the listener turns away.
- `?sound=a` is the plain sound of the browser, `?sound=b` (the default) is stronger, `?sound=c` the strongest. `src/theater/hearing.ts.md` has the numbers.
- `?check=tone` plays a tone from left to right before the microphone opens for the first time and again after each recording, to tell whether the phone plays stereo.
- No AR, no microphone and an empty recording are each said in words.
- The voice and the movement are in memory only.
- Needs Chrome on an Android phone with Google Play Services for AR. To be judged once with headphones and once on the phone's own speaker.

## Code

- `src/checks/voice-in-place/voice-in-place.ts` (the page), `voice-scene.ts`, `king-figure.ts` and `king-pictures.ts` (what is seen); in `src/theater/`: `mic-recorder.ts` (the recording), `hearing.ts` and `voice-sound.ts` (the sound), `pose-track.ts` (the movement).

## Tests

- `src/checks/voice-in-place/voice-in-place.test.ts` runs this page's markup in jsdom.
- `playwright-tests/voice-in-place.spec.js` renders the sound in Chromium.
- How it sounds, and which way Android sends the sound, only a phone can show.
