# `ring-follow-up.ts`

## Purpose

The page side of the neighbour ring (`ring=off` leaves it out): when to redraw
for a ring cell that arrived, what the scene pane says about the ring, and
which forest tiles still wait on a cell inside the seven.

## Public API

- `createRingFollowUp({ busy, refresh }): RingFollowUp`
  - `changed()`: the worker posted `ringChanged`. Refreshes at once when no
    refresh runs; otherwise holds the notice.
  - `busyChanged(busy)`: fed from the refresh cycle's `onBusyChange`. When a
    refresh ends with a notice held, refreshes once.
- `busyWithRingFollowUp(show, followUp)`: the page's refresh-busy setter.
  Shows busy or idle, then tells the follow-up. Last, because the follow-up
  refresh that `busyChanged(false)` starts sets the page busy again before
  the call returns; told first, the page would show idle while it runs.
- `ringPaneState(status)`: `{ ring: "loading" | "ready", cells: "held/wanted" }`
  for the pane's `data-ring` and `data-ring-cells`; `ready` once the ring
  settled (every wanted cell held or failed).
- `createRingForestWatch()`: `replied(key, reply, seven)` records each forest tile's
  latest reply; `waitingInside(cells)` counts the tiles whose latest reply is
  `not-ready` with a missing cell in `cells`. `main.ts` passes
  `ringFlower(position)` to both and writes the count to
  `data-ring-forests-waiting`. When the seven change (a move to another
  cell) the watch forgets every tile: the layer drops tiles that left its
  window without a further reply, and the tiles it still wants ask again
  when the moved city is drawn.

## Invariants & assumptions

- **A ring cell never interrupts a refresh.** The refresh is latest-wins
  (`latest-only.ts`): calling it while one runs aborts the run in flight,
  which may be the centre's own first draw. Notices during a run cost one
  follow-up refresh, however many arrive.
- **Why a separate forest count.** `data-forest-pending` cannot reach 0 at a
  real place, with or without the ring: the forest window is the drawn
  tiles' box cut to the ground square, and its corners always hold tiles
  that wait on cells outside the seven. The count inside the seven is the
  ring's own promise, so the browser suite waits on that.
- Pure: no DOM, no worker; `main.ts` wires all three.

## Examples

```ts
const followUp = createRingFollowUp({
  busy: () => refresh.busy,
  refresh: () => void refresh(),
});
worker.onNotice((n) => n.notice === "ringChanged" && followUp.changed());
```

## Tests

- `ring-follow-up.test.ts`: refreshes at once when idle; holds notices during
  a refresh and answers them once when it ends; `ringPaneState`'s `ready`
  and counts; the forest watch counting only tiles whose latest reply waits
  on a cell inside the seven, and forgetting a dropped tile once the seven
  move.
