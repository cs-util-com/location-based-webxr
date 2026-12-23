# voice-scene.ts

## Purpose

Draws the AR session: the king who speaks, with rings before his mouth that widen to the side he speaks to.

## Public API

- `createVoiceScene() -> { start(session, onFrame), show(speaker), hide(), pulse(loudness), stop() }`. Throws without WebGL; `start` rejects when the session cannot be drawn.
  - `onFrame(timeMs, pose)` - the frame's time on the page's clock, and the phone's pose.
  - `show(speaker)` - the pose of the phone the speaker held; every frame while the voice plays.
  - `pulse(loudness)` - 0 to 1; the rings light up with it.

## Invariants & assumptions

- `onFrame` gets `null` while the phone does not know its place.
- Poses are in the `local` space, which every AR session has.
- One scene per session; `stop` ends it for good and frees the king.

## Tests

- None of its own: it needs a graphics device. `voice-in-place.test.ts` replaces it; the king has his own tests.
