# script-stage.ts

## Purpose

Where the figure of another actor is while somebody acts with the text of the play.

## Public API

- `cueOf(run, voices, { actorId, takes }, now) -> Cue | null` - `sceneS`, the second of the scene at which that figure is seen; `isSpeaking`, whether its voice is heard; `isStill`, whether it waits. `null` for an actor without a take.
  - `run` is that of `script-turns.ts`, `voices` those of `script-voices.ts`, `takes` the kept ones of `actorId`, and `now` the second of the recording.
- Does not throw.

## Invariants & assumptions

- **Each figure has a second of its own.** Nobody knows how long the acted lines will take, so the others cannot follow one play head. Each goes on until its next line and waits there.
- While its line is spoken the figure is where it was as that line was recorded, so voice, mouth and movement stay together.
- When its line comes sooner than on the recording, the rest of the way is done in the breath before it (`BREATH_S`), faster but without a jump. Going back in the text does make it jump: the play is at another place then.
- Without a recorded line it stands where it begins. A voice that belongs to no line would be heard at the wrong place.

## Example

```ts
const cue = cueOf(run, voicesOf(takes), { actorId, takes: own }, now);
const figure = path.at(cue?.sceneS ?? headS, others, cue?.isStill ?? false);
```

## Tests

- `script-stage.test.ts` - goes to its line, waits and speaks; an early line; no recorded line, no take; no order of taps makes it leap.
