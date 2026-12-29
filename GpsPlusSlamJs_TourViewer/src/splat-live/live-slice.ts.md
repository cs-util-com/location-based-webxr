# live-slice.ts

## Purpose

The live page's state and rules.

## Public API

- `liveReducer`, `liveActions`, `LiveState`, `Refusal`.
- `progressOf(state)` - 0 to 1 for the thin line.

Example: `store.dispatch(liveActions.roundEnded(result))`.

## Invariants & assumptions

- The course is start, reading, preparing, training, rest, and round again from
  rest. An action out of its turn changes nothing.
- A round scored worse on the held-out photos is not kept. Nor is one
  without a score after one that has it: that is what a failing graphics card gives.
  Without any score the newer one is, unless even its score at the photos trained on
  is no number. The worker already fails such a round (`live-trainer.ts`), so the
  first round needs no rule here. The next round goes on from where training is,
  not from the kept splat.
- A failure keeps the kept round, which can still be saved.
- Splats, worker and picture are outside the store (`live-run.ts`).

`AR_PARTS` and `PART_SECONDS` describe the five loads. `liveActions.arRequested()` needs support and a training step. The slice keeps the active part, clock origin, countdown and one result per measured part, including an interrupted one. `live-run.test.ts` exercises the course.

## Tests

`live-slice.test.ts`, `live-slice.property.test.ts` (the kept score never falls).
