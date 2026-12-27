# small-play.ts

## Purpose

A play of 11 seconds for two, in code, and a voice without words.

## Public API

- `playAt(t) -> { you, partner }` - each a `Role`: place on the stage, `offset` of the head as `idle-motion.ts` takes it, `isSpeaking`. Repeats after `PLAY_S`.
- `PLAY_SPOTS` - the corners of where anybody stands.
- `madeUpVoice(t)` - loudness from 0 to 1, for `mouthOf`.

## Invariants & assumptions

- A function of time alone, without a jump, also from its end to its beginning.
- The steps are those of `synthetic-head-motion.ts`. Everything else is written here.

## Tests

`small-play.test.ts`.
