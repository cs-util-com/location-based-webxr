# `ring-follow-up.ts`

## Purpose

The page side of the neighbour ring (`ring=off` leaves it out): when to ask
for a ring cell that arrived, what the scene pane says about the ring, and
which forest tiles still wait on a cell inside the seven.

## Public API

- `createRingFollowUp({ busy, ask, show }): RingFollowUp`
  - `changed(status)`: the worker posted `ringChanged`. Without new data it
    calls `show`. With a new cell it calls `ask` at once when no refresh runs,
    and otherwise holds the cell.
  - `drawn(status, owed)`: a reply is on screen, planned from the ring in this
    state, with `owed` held cells still to ask for. Calls `show`, and drops a
    held cell this reply knew.
  - `busyChanged(busy)`: fed from the refresh cycle's `onBusyChange`. When a
    refresh ends with a cell still held, asks once.
  - `show(status, owed)` gets only states the page has asked the worker about.
  - What `ask` does is `main.ts`'s: the city loop, or a refresh when nothing is
    shown.
- `busyThen(show, ...followers)`: the page's refresh-busy setter. Shows busy or
  idle, then tells the followers in order. Last, because the end of a refresh
  can start the next one at once, which sets the page busy again before the call
  returns; told first, the page would show idle while it runs.
- `ringPaneState(status, owed)`: `{ ring: "loading" | "ready", cells: "held/wanted" }`
  for the pane's `data-ring` and `data-ring-cells`; `ready` once the ring
  settled (every wanted cell held or failed) and no held cell is owed.
- `createRingForestWatch()`: `replied(key, reply, seven)` records each forest tile's
  latest reply; `waitingInside(cells)` counts the tiles whose latest reply is
  `not-ready` with a missing cell in `cells`. `main.ts` passes
  `ringFlower(position)` to both and writes the count to
  `data-ring-forests-waiting`. When the seven change (a move to another
  cell) the watch forgets every tile: the layer drops tiles that left its
  window without a further reply, and the tiles it still wants ask again
  when the moved city is drawn.

## Invariants & assumptions

- **A ring cell never interrupts a refresh.** Cells that arrive during one
  cost one question when it ends, however many they are, and none when a later
  pass of that run knew them.
- **A notice without new data asks for nothing,** unless the ring settles with it: the
  details near the camera are built once no cell is on its way, so the last cell that
  is given up asks once. Any other failed cell moves only the ring's status. The status carries the `version` of the held data; compared
  with the version of the last reply it says whether there is anything to ask
  for. The ring still settles on the pane, which releases a waiting orbit.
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
  ask: () => cityLoop.wanted(),
  show: showRing,
});
worker.onNotice((n) => n.notice === "ringChanged" && followUp.changed(n.ring));
// after each drawn reply:
followUp.drawn(reply.ring, city.owed);
```

## Tests

- `ring-follow-up.test.ts`: asks at once when idle; holds cells during a
  refresh and asks once when it ends, or not at all when that refresh knew
  them; shows a failed cell without asking, but not before the cell that came
  first is drawn; `busyThen`'s order; `ringPaneState`'s `ready` and counts; the forest watch counting only tiles whose latest reply waits
  on a cell inside the seven, and forgetting a dropped tile once the seven
  move.
- `ring-follow-up.property.test.ts`, over any order of notices, passes and
  refreshes: no running refresh is cut off, no new cell stays unanswered once
  the page is idle, and only drawn states are shown.
