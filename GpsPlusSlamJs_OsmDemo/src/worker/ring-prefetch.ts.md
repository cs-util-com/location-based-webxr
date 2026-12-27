# `worker/ring-prefetch.ts`

## Purpose

The background fetches that fill the neighbour ring: the prefetch queue with
its results handed to the ring, a new request for a cell a move dropped and
the user wants again, and further tries for a cell whose fetch failed, so a
server that refused a request under load does not leave a hole
in the city until the user moves.

## Public API

- `createRingPrefetch({ fetchTile, ring, hasTile, changed, updating, schedule }): RingPrefetch`
  - `queue`: the `PrefetchQueue` the worker's updates steer (`replace`,
    `retain`), exactly as without the ring.
  - `updatesDone()`: the worker calls it when its last running update ended;
    a try that came due during the update starts then.
  - `changed` runs when the ring took a cell in or noted it failed
    (`ringPrefetchFetch`). A further failure of a cell already noted as
    failed is no change, and neither is a fetch dropped by a move: if its cell
    is wanted again, the wanted list is stated anew right after the fetch
    has settled (until then the queue counts the cell as being had).
  - `updating` says whether an update runs; `schedule(run, ms)` is the
    worker's `setTimeout`, a fake clock in the tests.

The pause before each further try is `RETRY_PAUSES_MS`
([`retry-pauses.ts`](../retry-pauses.ts.md)): 30 s, 60 s, 120 s, so three
further tries.

## Invariants & assumptions

- **One request at a time, never ahead of the user's own.** A try goes
  through the queue with the neighbours never asked for, after them. A pause that ends while an update runs starts nothing:
  the update states the list itself once its visible work is done, and
  `updatesDone` covers an update that failed before that. (A cell already
  queued when the update begins can still follow the one in flight; that is
  the queue's own rule.)
- **A try asks for neighbours only.** The cell the user stands in is never
  listed by a try, also while the index does not hold it: a server that
  refuses it would otherwise be asked again with every try of every
  neighbour. Its fetch is left alone when it already runs, as when the user
  walked into a neighbour on its way; a try takes it off the list when it only
  waits in the queue. The updates ask for it
  themselves, and [`own-cell-retry.ts`](own-cell-retry.ts.md) after a wait.
- **It ends.** Three further tries per cell and centre, then nothing until
  the ring centres on another cell. The servers are donated, and a cell is
  tens of megabytes.
- **A try does not reopen the ring.** The cell stays `failed` until its data
  is there, so `settled` (the pane's `data-ring`, the waiting orbit) never
  waits for one. A cell that arrives on a later try is one more change and is
  drawn like any other, also while an orbit runs.
- **A move ends the old centre's tries.** Every timer remembers the ring's
  `visit`; one from an earlier visit does nothing, also when the user is back
  at the old place, whose cells were then asked for anew.

## Examples

```ts
const ringPrefetch = createRingPrefetch({
  fetchTile: speculative,
  ring,
  hasTile: (tile) => pipeline.hasTile(tile),
  changed: () => postToMain({ notice: "ringChanged", ring: ring.status() }),
  updating: () => updatesInFlight > 0,
  schedule: (run, ms) => setTimeout(run, ms),
});
```

## Tests

- `ring-prefetch.test.ts`, with the real ring and queue and a fake clock: a
  failed cell asked for again without a move and drawn when it arrives; given
  up after three more tries with growing pauses, without a further notice;
  the ring settled meanwhile; a try behind the cells never asked for; none
  during an update, and one after it; a timer of a place left behind doing
  nothing, with fresh tries on the way back; a dropped cell wanted again
  fetched anew without a notice. While the index lacks the user's own
  cell: asked for neither with the neighbours nor by a try, and its running
  fetch, begun before the user walked in, not aborted.
- `ring-prefetch.property.test.ts`, over any order of moves, answers, pauses
  and updates: at most one request open; none started by a pause that ends
  during an update; at most four requests per cell and centre; the
  user's own cell never asked for; settled until followed anew; no cell forgotten. Both files use `ring-prefetch-fixture.ts`.
- `playwright-tests/data-and-caching.spec.js` ("the neighbour ring"): refused
  neighbours asked for a second time by a page nobody touches.
