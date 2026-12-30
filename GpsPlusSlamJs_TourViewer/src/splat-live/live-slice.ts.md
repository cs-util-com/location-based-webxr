# live-slice.ts

## Purpose

The live page's state and rules.

## Public API

- `liveReducer`, `liveActions`, `LiveState`, `Refusal`.
- `progressOf(state)` - 0 to 1 for the ring: a fifth for the preparation, the rest for
  the plan; the finish has the ring to itself.
- `canSave(state)`, `busyAr(state)`, `canTrain(state)` (no graphics card was refused),
  `canReplace(state)` (another recording may take the place of a run that came back).

Example: `store.dispatch(liveActions.paused())`.

## Invariants & assumptions

- The course is start, reading, preparing, training, then paused and back, or from
  paused to finishing, then ended. An action out of its turn changes nothing: Good
  enough only while paused, Pause neither in the finish nor while AR starts or runs.
- **`returned`** is a run of an earlier visit that had stopped. It is reached only from the
  start, while no recording is chosen (`earlierRun("opening")`, then `cameBack`). `wentOn`
  leads through the preparation again; Good enough ends it at once; another recording
  clears it. A run that was over comes back as `ended` with `back: "over"`.
- A refused graphics card does not take a run that came back away.
- No recording can be chosen while `earlier` is `looking` or `opening`: it would replace a
  splat nobody has seen. After another recording was opened it is `left`.
- `earlier` is what the start page tells of an earlier splat, `stopped` how often the run
  stopped in a row, `unkept` that nothing of it can be stored just now, `stored`
  that the disk has confirmed a splat of this run.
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
