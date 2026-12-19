# placeholder-cast.ts

## Purpose

Stand-ins for the characters that would play while a recording runs: three see-through cards each, with a tone that comes from their place. They only have to cost what real ones cost.

## Public API

- `tonesOf(count)` - the tones that sound while `count` characters play.
- `createToneCast(context) -> ToneCast` - the tones alone.
- `createCheckScene(context) -> ArScene` - cards, tones and the three.js renderer.

## Invariants & assumptions

- At most five characters, 1.8 m ahead of where the phone points, up or down too, the middle one first.
- The tones are 620 to 1400 Hz, apart enough to be told apart in a recording.
- `stop()` frees the renderer; a scene is used for one run.

## Tests

- Needs WebGL, Web Audio and WebXR, so no unit test; `ar-session.test.ts` covers how it is driven.
