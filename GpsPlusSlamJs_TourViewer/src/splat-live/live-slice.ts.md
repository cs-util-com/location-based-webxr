# live-slice.ts

## Purpose

The live page's state and rules.

## Public API

- `liveReducer`, `liveActions`, `LiveState`, `Refusal`.
- `progressOf(state)` - 0 to 1 for the ring: a fifth for the preparation, the rest for
  the plan; the finish has the ring to itself.
- `canSave(state)`, `busyAr(state)`.

Example: `store.dispatch(liveActions.paused())`.

## Invariants & assumptions

- The course is start, reading, preparing, training, then paused and back, or from
  paused to finishing, then ended. An action out of its turn changes nothing: Good
  enough only while paused, Pause neither in the finish nor while AR starts or runs.
- Steps that come in after a tap still count; a late one of the plan is ignored in the
  finish.
- `kept` is what can be saved: it never becomes an older splat, start splats (step 0) are
  none, and it has a `result` only at the end. A failure keeps it.
- `export` is apart from `save`: exporting never counts as saved. While it prepares,
  offers or writes no save starts, and the other way round; a save, a newer splat and the
  end of the run close it. A kind can be chosen only while it is offered and there.
- The time left is computed outside (`time-left.ts`); only its number is here.
- Splats, worker and picture are outside the store (`live-run.ts`).

`AR_PARTS` and `PART_SECONDS` describe the five loads. `liveActions.arRequested()` needs support and training. The slice keeps the active part, clock origin, countdown and one result per measured part, including an interrupted one. `live-run.test.ts` exercises the course.

## Tests

`live-slice.test.ts`, `live-slice.property.test.ts` (any order of events).
