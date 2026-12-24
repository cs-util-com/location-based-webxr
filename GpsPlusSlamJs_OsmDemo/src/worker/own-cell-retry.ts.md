# `worker/own-cell-retry.ts`

## Purpose

Asks again for the map cells the user's place needs while they are missing: the
cell the user stands in, and near a border the next one the scoring reaches
into. A server that refused one under load then does not leave the page
without it until the user moves. Works with and without the neighbour ring.

## Public API

- `createOwnCellRetry({ fetchTile, hasTile, updating, arrived, random? }): OwnCellRetry`
  - `follow(cells)`: an update starts at a place whose scoring can need
    `cells`, the user's own first. Ends a wait, since the update asks for the
    cells itself; a request already running for a cell still needed goes on,
    and the update's own fetch joins it (`InFlightRequests` in the tile
    source). Cells no longer needed are forgotten and their request is ended.
    Another own cell starts at the first wait again.
  - `missed(cells)`: that update could not load these cells. One that `follow`
    did not name is ignored. The own cell needs no report: it counts as missing
    while the index lacks it, also when the update failed as a whole.
  - `updatesDone()`: the last running update ended. With nothing missing
    everything stops; otherwise the next wait begins.
  - `fetchTile(cell, signal)` fetches into the cache. A rejection counts as
    refused and is reported nowhere: the status line already names the missing
    tile.
  - `hasTile` and `updating` are the worker's index and its count of running
    updates.
  - `arrived()` runs when a missing cell can be had: the worker posts
    `ownCellArrived` and the page refreshes, which reads the cell from the
    cache.
  - `random()` in [0, 1), `Math.random` by default: the random part of a wait.

## Invariants & assumptions

- **30, 60, 120, 240, then 300 s, each with 0 to 20 % on top**, so 360 s at
  most, counted from the end of whatever asked last, a try or an update. The
  numbers come from `backoffDelayMs` of the Osm library with its own random
  part switched off: full jitter may answer nearly 0, and these waits must
  never be shorter. The part on top keeps phones that were refused at one
  moment from asking again at one moment. The wait itself is its `sleep`.
- **One turn per wait, one request at a time.** A turn asks for the missing
  cells one after the other, the user's own first, so a second missing cell
  does not lengthen the wait for the first. It ends with the first cell that
  comes, because the page's refresh asks for the others itself, and after the
  running request when an update has asked for them meanwhile. No wait begins
  while a request runs, however long it takes. One try is one call of the tile
  source, not raced (`speculative: true`); the source may still go on to its
  other servers within that call, with its own pauses.
- **One at a time holds for this retry, not for the page.** Without the data
  saver the prefetch queue (`ring-prefetch.ts`) downloads the neighbours, also
  one at a time, so a try runs beside at most one neighbour's download. The two
  then fill both slots of the tile source, and another cell the user needs
  waits until one of them is free.
- **The waits are shared and start again at 30 s** when a missing cell reached
  the index (the servers answer again) and when the user's own cell changes.
- **A smaller circle forgets nothing.** A refresh scores in widening circles and
  only the wide ones reach over a border, so a report only ever adds cells;
  `follow` drops those the place cannot need.
- **It does not give up**, unlike the neighbours' tries: without these cells
  the city is missing or ends at the user's feet.
- **It ends** with the cells' arrival, with a move to a place that does not
  need them, and with the page: the timer lives in the worker, which the
  browser ends with it. A hidden tab goes on asking.
- **Told in vain, it waits on.** When the update after `arrived()` still lacks
  the cell, the next wait begins with its usual length, so page and worker
  cannot send each other round without a pause.
- **Not store state:** a timer and a request in flight. Which cells are missing
  is in the store, in the snapshot's `missingTiles`.
- **What it does not bound.** An update asks for a missing cell once per
  scoring pass, several times in a row. That follows something the user did,
  or the arrival of another missing cell.
- **Limit: a neighbour is reported only when the neighbours are skipped** (the
  data saver on and no `ring` in the link). Otherwise the prefetch asks for the
  neighbours, a refused one included, and a second asker
  would double the requests. Such a cell is then in the cache (and drawn with
  the ring), but the scores near the border take it in only at the next update.

## Examples

```ts
const ownCell = createOwnCellRetry({
  fetchTile: speculative,
  hasTile: (tile) => pipeline.hasTile(tile),
  updating: () => updatesInFlight > 0,
  arrived: () => postToMain({ notice: "ownCellArrived" }),
});
// An update starts; `chunk` is the scoring cell under the user.
ownCell.follow(userFirst(fetchTilesForScoreWorkingSet(chunk), position));
ownCell.missed(snapshot.missingTiles); // when the neighbours are skipped
ownCell.updatesDone(); // the last one ended
```

## Tests

- `own-cell-retry.test.ts`, with fake timers and a fixed random part: the waits
  and their limit; the random part on top; no second request while one is in
  flight, also over an update; told once and stopped on arrival; waiting on
  when told in vain; only reported when it came another way; an update
  restarting the wait, and bringing the cell itself; a request ended or
  forgotten once it has no purpose; a move. For a neighbour: asked for again
  with the same waits, only when reported and only while needed, not forgotten
  by a smaller circle, after the own cell in the same turn, not right after an
  update, from the first wait once the own cell came, and its request kept when
  the user walks into it.
- `own-cell-retry.property.test.ts`, over any order of updates, moves, answers
  and pauses: at most one request open, none during an update or for a cell
  the place does not need, each at least 30 s after whatever asked last.
- `playwright-tests/data-and-caching.spec.js` ("the data saver"): the wiring in
  the worker and the page, for the user's own cell and for a neighbour the
  scoring needs near a border.
