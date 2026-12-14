# `forest-settled.ts`

## Purpose

Holds work until the forests are drawn. `main.ts` feeds it the forest
layer's state changes with their tile counts (`createForestLayer`'s
`onState`); `boot-orbit.ts` queues the boot orbit (`orbit=<seconds>`) on
it once the boot has landed and a full city is drawn, so the orbit's timed frames
sample a drawn view, not the tiles arriving.

## Public API

- `ForestProgress`: `{ state, tiles, pending }`, the layer's state with its
  tiles held and pending.
- `createForestSettledQueue(): ForestSettledQueue`
- `whenSettled(progress, run)`: runs `run` at once when `progress` is
  settled, else queues it.
- `notify(progress)`: on a settled progress, runs every queued callback
  once and empties the queue.

## Invariants & assumptions

- Settled is `off`, or `ready` with tiles held or none pending.
- `ready` with nothing held and tiles pending is not settled: every tile
  waits for a cell to load, and the tiles are built and uploaded once it
  does (`dataChanged()` takes the layer back to `loading`). An orbit
  started then would time that.
- `ready` with tiles held is settled even with tiles pending: a tile over a
  cell the user never reached stays pending for good, so waiting for zero
  pending could hold the orbit forever. A place with no forest holds no
  tile and has none pending, and is settled too.
- `off` ends the wait like `ready`. A load that ends with the forests
  switched off (the user's switch, or a tile failure reverting it) must
  not hold the orbit forever, which would leave a phone sample with no
  frame times and nothing on the page saying why.
- Each callback runs once.

## Examples

```ts
const settled = createForestSettledQueue();
// onState: (state, counts) => settled.notify({ state, ...counts })
const { state, tiles } = forestLayer;
const { pending } = forestLayer.stats();
settled.whenSettled({ state, tiles, pending }, () =>
  buildingView.startOrbit(60),
);
```

## Tests

- `forest-settled.test.ts`: at once on `ready` and `off`; through `loading`
  then once on `ready`; a load that ends in `off` runs it; a `ready` with
  nothing drawn and tiles pending waits for a later one with tiles; a
  `ready` with tiles drawn and some pending, or with nothing pending, runs
  at once.

No test data required.
