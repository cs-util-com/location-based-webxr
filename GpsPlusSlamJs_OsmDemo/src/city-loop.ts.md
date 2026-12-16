# `city-loop.ts`

## Purpose

Asks the worker for the city's owed cells, one at a time, while no refresh
runs. A cell is owed while the page does not draw the build it should.

## Public API

- `createCityLoop({ ask, mayAsk, onBuilt, onFailed }): CityLoop`
  - `ask(signal)`: the worker call (`cityPart` in `worker/protocol.ts`).
  - `mayAsk()`: false while a refresh runs or no place is shown.
  - `onBuilt(reply)`: draws a `built` reply.
  - `onFailed(error)`: the call itself failed. A cell that could not be built
    is a `built` reply with `city.failed`, not a failed call.
  - `wanted()`: the city may lack a cell. Asks now, or as soon as it may.
  - `busyChanged(busy)`: fed from the refresh cycle's `onBusyChange`.

## Invariants & assumptions

- **At most one call is out.** The worker builds one cell per call, so it can
  answer a tap between two.
- **A refresh comes first.** Its start aborts the call in flight. The worker
  finishes a build it has begun, and its reply is dropped; the next question
  names what the page draws, so that cell is offered again.
- **Every refresh is followed by one question**, also when its last reply owed
  nothing: a dropped reply and heights that came during the last pass show up
  only by asking. An answer that owes nothing builds nothing.
- The last answer's `owed` decides whether to go on. A notice that came while
  the call was out is not counted on top: the worker answers in order, so the
  answer already knew it.
- `busy` from the worker, though this page runs no refresh, means that a pass
  the page gave up has not ended there. The loop asks again after 500 ms.
- After a failed call the loop rests until `wanted()` or the next refresh, so a
  broken worker is not asked forever.

## Examples

```ts
const cityLoop = createCityLoop({
  mayAsk: () => !refresh.busy && placeIsShown(),
  ask: (signal) => worker.call("cityPart", request(), { signal }),
  onBuilt: (reply) => draw(reply.city),
  onFailed: (error) => reportFailedBuild(error),
});
```

## Tests

`city-loop.test.ts`: one cell at a time until none is owed; silent during a
refresh and one question after it; an overtaken reply dropped; a cut-off call
not reported as a failure; nothing asked before a place is shown; the retry of
a busy worker; rest after a failed call. A property over any order of events:
never two calls out, none during a refresh, and nothing owed at the end.
