# `worker/ring-prefetch-fixture.ts`

## Purpose

Test support only: the real ring (`ring-cells.ts`) and the real queue
(`prefetch-queue.ts`) under `createRingPrefetch`, with a server the test
answers and a clock the test moves.

## Public API

- `HERE`, `FAR`: two positions in different fetch cells whose rings do not
  overlap. The index holds the centre cell of both, unless told otherwise.
- `ringPrefetchHarness({ centreIndexed = true }): RingPrefetchHarness`: with
  `centreIndexed: false` the index holds neither centre cell, as while the
  server refuses the user's own cell too; `follow(position)` centres the
  ring; `leaveFor(position)` is what an update does before its own fetch;
  `answer(ok)` settles the request in flight; `pass(ms)` moves the clock
  and runs what came due; `setUpdating(value)` says whether the user's update
  runs; `settleWithOneFailure()` leaves a ring of five held cells and one
  failed. `requested`, `aborted`, `open()`, `waiting()` and `changed()` are what a test
  reads.

## Invariants & assumptions

- The fake server ignores an abort, like a cache read: the request stays open
  until the test answers it. `aborted` names the cells it was told to drop.
- `answer` and `pass` return after the promises they settled have run, with
  microtasks only, so a property test can take thousands of steps.

## Tests

None of its own; it is exercised by the two test files named above.
