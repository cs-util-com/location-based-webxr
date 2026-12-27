# made-up-take.ts

## Purpose

A made-up recording for `soft-cut.html`: four sentences in one go, and the same with three that failed and were said again from another place. Nobody was recorded for it.

## Public API

- `oneTake(size) -> MadeUpTake` - 12 s without a cut.
- `takeWithRepeats(size, amount) -> MadeUpTake` - about 12 s once its three `cuts` are left out. `amount` is `little` (6 cm, 10 degrees), `clearly` (29 cm, 45 degrees) or `away` (50 cm, 150 degrees): how much the figure stands differently from one sentence to the next.
- `MadeUpTake` - `{ placedAt(t), loudnessAt(t), lengthS, cuts }`, in seconds of the recording.
- `recordedSecond(cuts, sceneS) -> { takeS, cutsBefore }`, `playedS(take)` - what plays when, and for how long.
- None throws.

## Invariants & assumptions

- The recording with repeats runs on: each sentence is followed by a try of the next one that fails after a second, then the actor goes back to where they say it again.
- The cuts are found as in a real recording: `silenceAround` from the voice, `chooseCut` from the movement.
- A small figure goes a third of the ways, as one that is carried does.
- Everything depends on the second alone.

## Example

```ts
const { placedAt, cuts } = takeWithRepeats(size, "clearly");
placedAt(recordedSecond(cuts, 3.5).takeS);
```

## Tests

- `made-up-take.test.ts` - the lengths, four whole sentences, silence at each cut, no jump of its own.
