# `worker/own-cell-retry.ts`

## Purpose

Asks again for the map cell the user stands in while it is missing, so a
server that refused it under load does not leave the page without a city until
the user moves. Works with and without the neighbour ring.

## Public API

- `createOwnCellRetry({ fetchTile, hasTile, updating, arrived }): OwnCellRetry`
  - `follow(cell)`: an update for the user in this cell starts. Ends a wait,
    since the update asks for the cell itself; a request already running goes
    on, and the update's own fetch joins it (`InFlightRequests` in the tile
    source). Another cell ends the old one's wait and request and starts at
    the first wait again.
  - `updatesDone()`: the last running update ended. With the cell in the index
    everything stops; without it the next wait begins.
  - `fetchTile(cell, signal)` fetches into the cache. A rejection counts as
    refused and is reported nowhere: the status line already names the missing
    tile.
  - `hasTile` and `updating` are the worker's index and its count of running
    updates.
  - `arrived()` runs when the cell can be had: the worker posts
    `ownCellArrived` and the page refreshes, which reads the cell from the
    cache.

## Invariants & assumptions

- **30, 60, 120, 240, then 300 s**, each counted from the end of whatever asked
  last, a try or an update. The numbers come from `backoffDelayMs` of the Osm
  library with its random part switched off: full jitter may answer nearly 0,
  and these waits must never be shorter. The wait itself is its `sleep`.
- **One request at a time.** No wait begins while a request runs, however long
  it takes. One try is one call of the tile source, not raced
  (`speculative: true`); the source may still go on to its other servers
  within that call, with its own pauses.
- **It does not give up**, unlike the neighbours' tries: without this cell
  there is no city.
- **It ends** with the cell's arrival, with a move to another cell, and with
  the page: the timer lives in the worker, which the browser ends with it. A
  hidden tab goes on asking.
- **Told in vain, it waits on.** When the update after `arrived()` still lacks
  the cell, the next wait begins with its usual length, so page and worker
  cannot send each other round without a pause.
- **Not store state:** a timer and a request in flight. That the cell is
  missing is in the store, in the snapshot's `missingTiles`.
- **What it does not bound.** An update asks for a missing cell once per
  scoring pass, several times in a row. That follows something
  the user did.

## Examples

```ts
const ownCell = createOwnCellRetry({
  fetchTile: speculative,
  hasTile: (tile) => pipeline.hasTile(tile),
  updating: () => updatesInFlight > 0,
  arrived: () => postToMain({ notice: "ownCellArrived" }),
});
ownCell.follow(cellUnder(position)); // an update starts
ownCell.updatesDone(); // the last one ended
```

## Tests

- `own-cell-retry.test.ts`, with fake timers: the waits and their limit; no
  second request while one is in flight, also over an update; told once and
  stopped on arrival; waiting on when told in vain; only reported when it came
  another way; an update restarting the wait, and bringing the cell itself; a
  request ended or forgotten once it has no purpose; a move.
- `own-cell-retry.property.test.ts`, over any order of updates, moves, answers
  and pauses: at most one request open, none during an update or for a cell
  the user left, each at least 30 s after whatever asked last.
