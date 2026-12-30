# `worker/worker-start.ts`

## Purpose

Starts the demo's worker and joins it to the page's calls (`rpc-client.ts`). A
request for the worker's file that hangs is overtaken by a second one: the browser
itself waits without a limit, and the page has nothing without its worker.

## Public API

- `startWorker(create, onFatal): Transport`
  - `create(again)` makes a worker. For the second request (`again`) its address must
    differ from the first's, or the browser lets it wait for the same hanging answer.
  - `onFatal(message)`: a worker-level failure. The worker then never replies and its
    `error` event names no call, so the caller rejects its calls and tells the user.
- `WORKER_STARTED`: what the worker posts once it listens. It goes no further than here.
- `ASK_AGAIN_MS`: 10 s of silence before the second request.
- `StartingWorker`: the part of a `Worker` it uses.

## Invariants & assumptions

- What is posted before a worker has started waits, and goes to the one that is used.
- The first request goes on beside the second. The worker that starts first is used and
  the other ended. On a line that is slow but not dead the two share it, so the start can
  take up to twice the rest of the first download.
- A file that fails is asked for again at once. Two requests at most: `onFatal` comes when
  neither can start any more.
- After the start an `error` is final; there is no restart.

## Examples

```ts
const transport = startWorker(
  (again) => new Worker(again ? secondUrl : url, { type: "module" }),
  (message) => worker.fail(message),
);
```

## Tests

`worker-start.test.ts`: messages kept until the start, the second request (when, which
of the two is used, both failing), a death after the start, and the end of the page.
`playwright-tests/boot-and-shell.spec.js`: a dead worker is shown in the page.
