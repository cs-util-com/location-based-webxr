# clip-time.ts

## Purpose

When a recorded second of a take plays. A take is a recording and never changes; a clip says which part of it plays from when on. This is the only place where a second of the scene becomes a second of the recording and back.

## Public API

- `ClipTime` - `startS` (second of the scene), `fromS?` (second of the recording that plays then, 0 unless given), `pauses?`.
- `Pause` - `fromS`, `toS` in seconds of the recording, `lengthS` in seconds of the scene.
- `takeSecond(clip, sceneS)`, `sceneSecond(clip, takeS)` - the pair. Both also answer before the clip and behind its end, where the time goes on evenly.
- `clipSecond(clip, takeS)`, `takeSecondAfter(clip, s)` - the same pair, counted from the start of the clip instead of from the start of the scene.
- `endSecond(clip)` - the recorded second with which a clip of `lengthS` ends.
- `leftSecond(older, take)` - the recorded second of `older` at which `take` goes on from it: `leftAtS` when the take has it, else worked out from the two starts.
- `stretchesOf(clip, lengthS)` - what is heard: every part in which the recording runs at its own speed.
- `pausesIn(value)` - the pauses in a parsed file; `null` when any of them is wrong.
- None throws.

## Invariants & assumptions

- **Two meanings of a length, two names.** `lengthS` is how long something lasts in the scene. How long a recording is, is called `recordedS`. The two are equal only for a clip that is not cut and has no pauses.
- Without `fromS` and `pauses` the pair is `sceneS - startS` and `startS + takeS`, to the last bit. Every play that was recorded before clips existed depends on that.
- Pauses are in their order, do not overlap and last longer than 0, so the time never runs backwards and every second of the scene has exactly one second of the recording. Time runs evenly within a pause.
- Pauses before `fromS` change nothing. Pauses behind the end of a clip stay in it: the clip may become longer again.
- One wrong pause makes the whole list wrong. Leaving it out would shift everything behind it.

## Example

```ts
const clip = { startS: 100, pauses: [{ fromS: 2, toS: 4, lengthS: 6 }] };
takeSecond(clip, 105); // 3: halfway through a rest that lasts three times as long
sceneSecond(clip, 5); // 109
```

## Tests

- `clip-time.test.ts` - property tests: equal to the plain sum without pauses, there and back, never backwards, no jump while a pause is pulled, and everything outside a pulled pause heard once at its second; examples for cuts and for wrong files.
- `old-plays.golden.test.ts` - plays recorded before clips existed look and sound as they did.
