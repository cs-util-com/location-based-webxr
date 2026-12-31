# `worker/rpc-client.ts`

## Purpose

Turns a message channel into awaitable, abortable function calls. All the
bookkeeping `postMessage` does not give you: correlation, failure-to-rejection,
cancellation that reaches the worker, and cleanup.

## Public API

- `createRpcClient(transport, { onNotice? }): RpcClient`
  - `onNotice(notice)` receives the worker's unsolicited `WorkerNotice`s
    (see `protocol.ts.md`). A notice is checked FIRST and handed on; it has
    no id, so it can never settle or reject a pending call. A throwing
    subscriber is swallowed, so it cannot break the listener every reply
    arrives through.
  - `call(kind, payload, { signal? })` — resolves with the worker's value, rejects
    with `Error(message)` on `ok: false` (a `MeshBuildError` when the reply
    carries a well-formed `failedBuild`; a malformed one is dropped; its
    `stack` is the worker's when the reply carries one as a string), rejects
    with `RpcAbortError` if the
    signal fires. Typed by `WorkerCalls[kind]`.
  - `call`'s `onStep(step)` receives what the worker has ready before the reply
    (`WorkerStep`), in order, and settles nothing. Steps go to the call with
    their id only; after an abort or a reply that call is forgotten and a late
    step is dropped. When `onStep` throws, the call ends like an aborted one
    but rejects with that error, so the caller reports it like any other.
  - `fail(message)` — records a fatal worker failure. Rejects every pending call
    **and every later one** with `message`, without terminating the transport.
    This is the method the app's failure path depends on: `main.ts` wires it to
    `startWorker`'s `onFatal` ([`worker-start.ts`](worker-start.ts.md)).
  - `dispose()` — rejects every pending call, then terminates the transport.
- `RpcAbortError` — so a caller can distinguish "superseded" from "failed".
- `Transport` — `{ post, listen, terminate }`. The seam that makes all of this
  testable without a worker.

## Invariants & assumptions

- **Every failure mode here is a hang or a leak, never a wrong answer.** That is
  why the tests are worth their length — none of these surface as a failing
  assertion anywhere else.
- **Replies are matched by id.** The worker finishes what it finishes first: an
  `explain` resolves in microseconds while the `update` it was requested during
  is still fetching. Without correlation the cheap call's answer would resolve the
  expensive call's promise.
- **Foreign messages are ignored, not assumed.** The channel is shared with
  whatever else posts to it (a bundler's HMR ping is the usual one), and throwing
  inside a `message` listener is uncatchable by the caller.
- **Abort posts to the worker, it does not merely drop the reply.** Dropping the
  reply locally is easy and useless — the worker would keep pulling ~21 MB for a
  position the user has left. `DemoPipeline` checks the signal **per tile**, which
  is the granularity where the saving actually is.
- **An already-aborted signal posts nothing.** Posting and immediately cancelling
  still hands the worker a job to start and stop, and for a fetch that can mean a
  request already on the wire.
- **The abort listener is removed on every settle path.** Left attached to a
  long-lived signal it keeps the resolver, and everything it closed over, alive
  for the life of the page.
- **`onFatal` is required because the tempting default is silence.** A worker that
  dies (syntax error in its module graph, OOM) fires `error` and then never
  replies to anything, so every pending call hangs. There is no id to correlate,
  so it cannot reject one call — the caller must surface it. In this app it
  becomes `fetchFailed`, since a dead worker means no data.
- **A fatal is sticky, because `error` fires exactly once.** The page stays
  interactive after a worker death, so the next category change re-enters
  `worker.call("update", …)`. If that call were posted rather than rejected it
  would never settle, `latestOnly.busy` would stay true forever, and the demo
  would wedge with the status line frozen mid-fetch — the same failure `fail()`
  exists to prevent, one interaction later. So `fail()` remembers its message
  and `call()` short-circuits on it.

## Examples

```ts
const client = createRpcClient(
  startWorker(
    () => new Worker(url, { type: "module" }),
    (m) => report(m),
  ),
);
const { snapshot, mesh } = await client.call("update", { position, category });
```

## Tests

`rpc-client.test.ts` — examples: resolution, out-of-order correlation,
failure-to-rejection, foreign messages, steps before a reply and none after an
abort, a call ended by a step that could not be taken, abort reaching the worker, no-post for a
pre-aborted signal, listener cleanup, dispose, and three for `fail` (pending
calls rejected, transport not terminated, and a call arriving _after_ the fatal
rejected rather than posted), plus the worker's stack on the rejection (and
the page's own when the reply carries none). The abort-post and listener-removal assertions were
**mutation-checked**: deleting either line fails exactly one test and nothing
else. The post-fatal test is likewise mutation-checked — removing the `fatal`
guard in `call()` makes it time out.
