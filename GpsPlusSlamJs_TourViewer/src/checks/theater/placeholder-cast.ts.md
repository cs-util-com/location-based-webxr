# placeholder-cast.ts

## Purpose

Stand-ins for the characters that would play while a recording runs: three see-through cards each, with a tone that comes from their place. They only have to cost what real ones cost.

## Public API

- `tonesOf(count)` - the tones that sound while `count` characters play.
- `placeOf(i)`, `CARD_WIDTH_M` - where character `i` stands from the person, and how wide it is.
- `createToneCast(context) -> ToneCast` - the tones alone.
- `createCheckScene(context) -> ArScene` - cards, tones and the three.js renderer.

## Invariants & assumptions

- At most five characters, 1.8 m ahead of where the phone points, up or down too, the middle one first, all within 20 degrees of it: an upright phone shows little more, and what is outside the picture is not drawn.
- The tones are 620 to 1400 Hz, apart enough to be told apart in a recording.
- `stop()` frees the renderer; a scene is used for one run.

## Tests

- `placeholder-cast.test.ts`: all five characters are inside an upright phone's picture. The rest needs WebGL, Web Audio and WebXR; `ar-session.test.ts` covers how it is driven.
