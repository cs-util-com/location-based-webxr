# `osm-tiles-worker.ts`

## Purpose

The `osm-tiles` Worker entry (`wrangler.toml` `main`): wires the bindings
into the HTTP routes and runs the serial queue consumer that fills and
verifies tiles.

## Public API

- default export `{ fetch, queue }`:
  - `fetch(request, env, ctx)` - `handleRequest` with the clock and the
    runtime's `waitUntil`, in which a GET's fill is queued after the answer.
    A route exception returns an empty 500 with open CORS and
    `Cache-Control: no-store`. For example, a failed bucket read records
    `kind: "fetch"` in `state/last-request-error`. Unexpected background
    rejections record `kind: "background"` and resolve. Both writes use
    `recordRequestError` and can fail silently. The 500 returns without
    waiting for storage, even if `waitUntil` refuses the work. Each
    background promise settles after at most 25 seconds to avoid a runtime
    cancellation warning. Finishing early clears the timer. The deadline
    stops waiting without cancelling the underlying operation. If a GET's queue
    send never settles, the cell's pending marker may stay in the bucket: it
    stops counting after two hours and the next sweep removes it; when the
    message was delivered after all, the consumer clears it once the
    fill has run (a busy hold keeps it and sends the message again).
  - `queue(batch, env)` - for each message: validate the cell and kind
    (`fill`, `refresh`, `replace` run `fillTile`; `verify` below);
    sweep the pending markers (stale ones and any still flagged running,
    which belong to a killed run) and mark this cell running; `fillTile`
    with the OSM package's `DEFAULT_OVERPASS_ENDPOINTS`, the global
    `fetch`, the `USER_AGENT` var and the daily cap; log one JSON line with
    the outcome (what `wrangler tail` and the dashboard show); clear this
    cell's marker, also when the fill threw; send the same message again
    with `delaySeconds` when the outcome carries `retryInS` (a short retry
    after a busy response or no request), without a pending marker, so waiting cells
    take no backlog slot; ack. A `verify` message runs
    `verifyTile` with the `DAILY_VERIFY_CAP` var instead, logs one
    `{verify: ...}` line, and neither marks nor clears the pending marker
    (a fill of the same cell may be queued behind it). It sweeps the stale
    verifying markers first and, when it ends (also when it threw),
    clears the cell's marker only if it names this message's ETag: a
    report of a newer object may have written its own meanwhile. Fills
    get the `DAILY_REPLACE_CAP` var as the replace share.
- `QueueBatch` - the minimal batch shape.

## Invariants & assumptions

- Only the queue consumer logs. Even with invocation logs off, the runtime
  attaches the request event to console lines and uncaught errors. An
  exception escaping `fetch` or a rejected `waitUntil` could therefore link
  a visitor's address to the requested area.

- **Every message is acknowledged**, also one whose fill threw: the queue
  has `max_retries = 0` and never re-sends on its own. A fill that met busy
  operators is sent again by this consumer, at most three times, each after
  the backoff in its failure record; any other failure waits for the next
  GET after its backoff.
- **During a busy hold, fills wait without a request.** Standing refusals
  alongside busy answers still allow a hold. When a fill
  wrote the hold (`readBusyUntil`), each following `fill`, `refresh` or
  `replace` is sent again unchanged, for when the hold has passed. It uses up
  none of the cell's rounds and writes no failure record; its pending marker
  stays, so a GET queues no second message and the backlog counts it. A
  verify asks no server and is never held.
- **What ends the waiting**, so that no message circles for ever: a hold
  starts only from a fill that sent real requests, each counted in the daily
  cap, and a cell has at most four such rounds before it waits for a new GET;
  a spent cap sends nothing and so starts no hold. Independent of that, a
  message older than 24 hours is dropped (`dropped-busy`), as is one that
  finds `MAX_PENDING_FILLS` other cells waiting; the next GET asks again.
  The second bound also limits the queue operations: at most about 28
  messages of 3 operations per hold, some 100 holds a day.
- Serial by configuration: `max_batch_size = 1`, `max_concurrency = 1`.
  A verify never runs beside a queued fill. An external upload can still
  replace the tile, so verification rechecks the ETag before deletion.

## Tests

`wrangler-config.test.ts` pins that the runtime's request logs, which hold
the visitor's IP address, stay off. `routes.test.ts` exercises the entry
with console calls monitored and failing queue and bucket bindings.
`osm-tiles-worker.test.ts` checks the readable 500, its private record and
a stalled diagnostic, a stalled send, deadline cleanup, a background
rejection and an error that cannot be stringified. A held retry without
a pending marker gets one.

`osm-tiles-worker.test.ts`: the hold (only the first of several cells asks,
the others go round unchanged and fill afterwards, every cell ends when the
servers stay busy, the dropped messages, a verify not held), the fetch path with its fill queued in
`waitUntil`, the delayed retries of a busy fill, an invalid message dropped and
acked, a throwing fill logged and acked, the marker cleared after a fill
that threw, the running mark plus the sweep of a killed run's marker, and a
verify message deleting a bad tile without touching the cell's marker,
a verify clearing its verifying marker and sweeping a stale one, a verify
leaving a marker that names another object, a replace message run as a
fill of its cell, and `DAILY_REPLACE_CAP` reaching the replace.
