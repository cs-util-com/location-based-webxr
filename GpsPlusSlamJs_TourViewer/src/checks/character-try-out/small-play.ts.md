# small-play.ts

## Purpose

A play of 27.5 seconds for two, in code, and a voice without words.

## Public API

- `playAt(t) -> { you, partner }` - each a `Role`: place on the stage, `offset` of the head as `idle-motion.ts` takes it, `isSpeaking`. Repeats after `PLAY_S`.
- `PLAY_SPOTS` - the corners of where anybody stands.
- `madeUpVoice(t)` - loudness from 0 to 1, for `mouthOf`.

## Invariants & assumptions

- A function of time alone, without a jump, also from its end to its beginning.
- One of them walks across before the other: there at 1 m/s, back at 0.45 with a nod, a stop, on at 1, once more at 1.3, and back. It looks where it goes.
- `PLAY_SPOTS` holds all of that, so the camera stands far enough away.
- The steps are those of `synthetic-head-motion.ts`. Everything else is written here.

## Tests

`small-play.test.ts`.
