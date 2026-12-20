# voice-in-place.html

## Purpose

A small AR page to judge one thing by ear: does a recorded voice sound as if it comes from the place where it was spoken, and is it clearer in front of it than behind? It measures and stores nothing. It is a build entry linked from nothing (served at `/tour/voice-in-place.html` on the site).

## What it does

- "Start AR" asks for the microphone, then starts AR.
- In AR, one button: "Record voice", then "Done". The voice plays at once from where the phone was when recording began, again and again with a short pause, until "Record again" or the end of AR.
- A glowing ball stands there; the rings widen to the side the voice speaks to, and both swell with it.
- No AR, no microphone and an empty recording are each said in words.
- The recording is in memory only.
- Needs Chrome on an Android phone with Google Play Services for AR. Best with headphones.

## Code

- `src/checks/voice-in-place/voice-in-place.ts` (the page), `voice-sound.ts` (place and sound), `voice-scene.ts` (what is seen).

## Tests

- `src/checks/voice-in-place/voice-in-place.test.ts` runs this page's markup in jsdom.
- How it sounds, and which way Android sends the sound, only a phone can show.
