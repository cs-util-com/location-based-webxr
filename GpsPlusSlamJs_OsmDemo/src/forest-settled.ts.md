# `forest-settled.ts`

## Purpose

Holds work until the forests stop loading. `main.ts` feeds it the forest
layer's state changes (`createForestLayer`'s `onState`) and queues the boot
orbit (`orbit=<seconds>`) on it, so the orbit's timed frames sample a
loaded view.

## Public API

- `createForestSettledQueue(): ForestSettledQueue`
- `whenSettled(state, run)`: runs `run` at once when `state` is `ready` or
  `off`, else queues it.
- `notify(state)`: on any state but `loading`, runs every queued callback
  once and empties the queue.

## Invariants & assumptions

- Settled means "not loading": `off` ends the wait like `ready`. A load that
  ends with the forests switched off (the user's switch, or a tile failure
  reverting it) must not hold the orbit forever, which would leave a phone
  sample with no frame times and nothing on the page saying why.
- Each callback runs once.

## Examples

```ts
const settled = createForestSettledQueue();
// onState: (state) => settled.notify(state)
settled.whenSettled(forestLayer.state, () => buildingView.startOrbit(60));
```

## Tests

- `forest-settled.test.ts`: at once on `ready` and `off`; through `loading`
  then once on `ready`; a load that ends in `off` runs it.

No test data required.
