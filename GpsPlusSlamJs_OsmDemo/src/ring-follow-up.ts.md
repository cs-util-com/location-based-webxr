# `ring-follow-up.ts`

## Purpose

The page side of the neighbour ring (`ring=off` leaves it out): when to redraw
for a ring cell that arrived, what the scene pane says about the ring, and
which forest tiles still wait on a cell inside the seven.

## Public API

- `createRingFollowUp({ busy, refresh, show }): RingFollowUp`
  - `changed(status)`: the worker posted `ringChanged`. With nothing new to
    draw it calls `show(status)`. With a new cell it refreshes at once when
    no refresh runs, and otherwise holds the cell.
  - `drawn(status)`: a pass is on screen, built from the ring in this state.
    Calls `show(status)`, and drops a held cell this pass drew.
  - `busyChanged(busy)`: fed from the refresh cycle's `onBusyChange`. When a
    refresh ends with a cell still held, refreshes once.
  - `show` gets only states whose every held cell is drawn, so the pane never
    runs ahead of the city.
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
  which may be the centre's own first draw. Cells that arrive during a run
  cost one follow-up refresh, however many they are, and none when a later
  pass of that run drew them.
- **A notice that changes nothing drawn costs no refresh.** A failed cell
  moves only the ring's status. The status carries the `version` of the held
  data; compared with the version of the last drawn pass it says whether
  there is anything to draw. The ring still settles on the pane, which
  releases a waiting orbit.
- **Before the first pass nothing counts as drawn**, so a notice then waits
  for the boot's own passes.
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
  refresh: () => void refresh("ring"),
  show: showRing,
});
worker.onNotice((n) => n.notice === "ringChanged" && followUp.changed(n.ring));
// after each drawn pass:
followUp.drawn(reply.ring);
```

## Tests

- `ring-follow-up.test.ts`: refreshes at once when idle; holds cells during
  a refresh and answers them once when it ends, or not at all when that
  refresh drew them; shows a failed cell without a refresh, but not before
  the cell that came first is drawn; `ringPaneState`'s `ready`
  and counts; the forest watch counting only tiles whose latest reply waits
  on a cell inside the seven, and forgetting a dropped tile once the seven
  move.
- `ring-follow-up.property.test.ts`, over any order of notices, passes and
  refreshes: no running refresh is cut off, no new cell stays unanswered once
  the page is idle, and only drawn states are shown.
