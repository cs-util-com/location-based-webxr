# strip-pauses.ts

## Purpose

Draws the pauses that tidying up makes short over the lanes of the open strip: where each is, how long it was, and how long it becomes.

## Public API

- `createPauseMarks(camera) -> { bands, numbers, place(lanes, pauses) }`
  - `bands` and `numbers` - elements for the host to put over the lanes and over the time marks.
  - `place` - puts them where the pauses are in the view of `camera`. `lanes` have the pauses short already. An empty list takes all of them away.
- None throws.

## Invariants & assumptions

- The old length stands crossed out above the new one, in the place of the numbers of the time marks, which the style sheet hides meanwhile.
- Of two numbers that are nearer than 40 px only the first is shown; a closer view has both. The band of each pause is always there.
- A pause of a speech that is not there is not drawn.

## Example

```ts
marks.place(play.lanes, model.tidied ?? []);
```

## Tests

- `timeline-strip.test.ts` - the two numbers, two that touch, one of no speech, and that all are gone again.
