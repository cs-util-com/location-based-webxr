# `worker/worker-times.ts`

## Purpose

How long the worker's long steps took, for the perf log's `workerTimes`
section (`perf=1` only): the last terrain load, each build of a map cell, the
last ground paint, the last exact water, the last details near the camera.

## Public API

- `new WorkerTimesLog(now)`, `now` a monotonic clock in ms.
  - `start(step)` starts a step's clock and returns the function that stops it
    and keeps the time: under `"cell"` in a list, under the others as the last
    one.
  - `terrainLoaded(load)` keeps a `TerrainLoadTimes` as the last one.
  - `latest(cellWrites?)` is the `WorkerStepTimes` of `protocol.ts`, a copy,
    with the cell writes given (`{ stored, failed, ms }`, zeros by default).
- `CELL_TIMES_KEPT` (64): the newest cell builds are kept, all are counted.

## Invariants & assumptions

- **Always kept, sent only when asked.** A terrain request does not say whether
  the log is on, and a few clock readings cost nothing. The worker puts
  `latest()` on a reply only with `reportMemory`.
- **A step that fails leaves no time:** its clock is never stopped.
- A paint, the water and the details are synchronous, so their times are the
  worker's own. A cell build rests ([`in-pieces.ts`](in-pieces.ts.md)), so its
  time also holds what the worker answered meanwhile.
  The terrain load's `waitMs` is not: it holds the download and whatever else
  the worker did until the heights were there. `sampleMs` after it is.
- **The cell writes are not timed here.** The tile source counts them
  (`CachingSource.stats`); no reply waits for them.
- **What is left out.** A superseded load, and the second sampling when a better
  elevation source answers later. The border squares of the city, the
  areas and the forest tiles are other steps.
- The times travel with an `update` or a `cityPart` reply, so a terrain load
  shows in the log once the city has answered after it.
- No cell is named: a cell's id is a place.

## Examples

```ts
const times = new WorkerTimesLog(nowMs);
const stop = times.start("cell");
const part = buildTheCell();
stop();
times.latest({ stored: 1, failed: 0, ms: 240 });
// { cells: { built: 1, ms: [812.3] }, cellWrites: { stored: 1, failed: 0, ms: 240 } }
```

## Tests

`worker-times.property.test.ts`: after any run of steps, failed ones included, the log says what the whole history says, and no earlier answer changes. `worker-times.test.ts`: the cells in order with the last paint, an error, the
last terrain load, the bound on the list, the cell writes it is given, and that
a reply is a copy.
