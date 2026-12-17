# `osm-tiles-worker.ts`

## Purpose

The `osm-tiles` Worker entry (`wrangler.toml` `main`): wires the bindings
into the HTTP routes and runs the serial queue consumer that fills and
verifies tiles.

## Public API

- default export `{ fetch, queue }`:
  - `fetch(request, env, ctx)` - `handleRequest` with the clock and the
    runtime's `waitUntil`, in which a GET's fill is queued after the answer.
  - `queue(batch, env)` - for each message: validate the cell and kind
    (`fill`, `refresh`, `replace` run `fillTile`; `verify` below);
    sweep the pending markers (stale ones and any still flagged running,
    which belong to a killed run) and mark this cell running; `fillTile`
    with the OSM package's `DEFAULT_OVERPASS_ENDPOINTS`, the global
    `fetch`, the `USER_AGENT` var and the daily cap; log one JSON line with
    the outcome (what `wrangler tail` and the dashboard show); clear this
    cell's marker, also when the fill threw; send the same message again
    with `delaySeconds` when the outcome carries `retryInS` (a fill that
    only met busy operators), without a pending marker, so waiting cells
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

- **Every message is acknowledged**, also one whose fill threw: the queue
  has `max_retries = 0` and never re-sends on its own. A fill that met busy
  operators is sent again by this consumer, at most three times, each after
  the backoff in its failure record; any other failure waits for the next
  GET after its backoff.
- Serial by configuration: `max_batch_size = 1`, `max_concurrency = 1`.
  So a verify never runs beside a fill: a tile cannot be replaced between
  the verify's read and its delete.

## Tests

`osm-tiles-worker.test.ts`: the fetch path with its fill queued in
`waitUntil`, the delayed retries of a busy fill, an invalid message dropped and
acked, a throwing fill logged and acked, the marker cleared after a fill
that threw, the running mark plus the sweep of a killed run's marker, and a
verify message deleting a bad tile without touching the cell's marker,
a verify clearing its verifying marker and sweeping a stale one, a verify
leaving a marker that names another object, a replace message run as a
fill of its cell, and `DAILY_REPLACE_CAP` reaching the replace.
