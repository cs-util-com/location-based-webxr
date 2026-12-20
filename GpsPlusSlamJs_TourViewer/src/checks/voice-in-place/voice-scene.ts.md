# voice-scene.ts

## Purpose

Draws the AR session: a glowing ball where the voice is, with rings widening to the side it speaks to.

## Public API

- `createVoiceScene() -> { start(session, onFrame), show(place), hide(), pulse(loudness), stop() }`. Throws without WebGL; `start` rejects when the session cannot be drawn.

## Invariants & assumptions

- `onFrame` gets `null` while the phone does not know its place.
- Poses are in the `local` space, which every AR session has.
- One scene per session; `stop` ends it for good.

## Tests

- None of its own: it needs a graphics device. `voice-in-place.test.ts` replaces it.
