# page-view.ts

## Purpose

What the theater page says and offers in each state: one main thing to do, and beside it only what belongs to the moment. Words and buttons are values here, so each state can be tested without a page.

## Public API

- `dockView(state, headS) -> { text, isBad, acts }` - the dock in AR.
- `takingView(state, leftS, ranS) -> { count, running, thumb }` - over the picture of the camera while a take is made.
- `stripModel(state) -> StripModel` - what `timeline-strip.ts` draws.
- `startView(state) -> StartView` - the page before and after AR.
- `playedTakes(state)` - the takes that are seen and heard: the kept ones without those the waiting take would replace, and the waiting one.
- `undecided(state)` - how many takes wait for a decision.
- `statusOf(state, takeId) -> TakeStatus | null`, `VOICELESS` - the words for a take without a sound.
- None throws.

## Invariants & assumptions

- There is at most one main button. The takes themselves are never listed as buttons: they are blocks on the strip.
- **A kept take can be missing.** After a crash while files were being deleted, or on a full disk, the scene may name a take whose files are gone (`read()` gives `null`). It is marked on the strip, said so when it is picked, offered to be recorded again, and the rest of the scene plays.
- A take without a sound is not offered to be kept, and a dropped one is not offered to be brought back.
- A take that was cut off says why and that it is safe up to there. One that is found later says that it was never decided.
- A new scene and the zip are offered once the scene holds anything. The words beside the zip say how many takes in it nobody has decided about.
- The last 5 s of the longest take are counted down. A phone that finds no place for 1 s after the count is told to move.

## Example

```ts
const { text, acts } = dockView(store.getState(), headS);
```

## Tests

- `page-view.test.ts` - words and buttons of each state, missing and silent takes, what fades while a take is made, the count, the page outside of AR.
