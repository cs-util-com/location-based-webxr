# `source/deferred-writes.ts`

## Purpose

Lets a fetched map cell be drawn before it is written to the store. Turning a
dense cell (about 20 MB) into a string and writing it takes hundreds of
milliseconds; nobody should wait for that to see the city.

## Public API

- `DeferredWrites<T>({ write(key, value), turn? })`
  - `get(key)`: the value on its way, until its write has ended.
  - `add(key, value)`: queues it; replaces one still waiting.
  - `drop(key)`: forgets it, resolves when no write is in progress.
  - `settled()`: resolves when nothing is waiting or being written.
- `WriteHold`: `hold()` returns a release; `turn()` resolves in a task in which
  nobody holds, or after `WRITE_HOLD_MAX_MS` (30 s). Only `WriteHold` is exported from the package, for the
  `writeTurn` option of `CachingSource`.

## Invariants & assumptions

- **One write at a time, each after its own turn**, so two dense cells do not
  hold a worker back to back.
- **`CachingSource` queues its refreshes of old tiles here too**: they need the
  same order, one at a time and each after its turn. Their value is only the
  data time of the old tile; a refresh that finds a visible download running
  queues itself again.
- **A value is held until its write has ended**, so a reader in between gets it
  from here and downloads nothing.
- **The newest value wins.** One that arrives during the write of an older one
  is written next.
- **A failed write or a broken turn stops nothing**: the value is let go and
  the next one is written. Reporting the failure is `write`'s job.
- **A hold delays each write by 30 s at most.** Someone who walks or clicks on
  asks for the next picture before the last hold is released, so there may
  never be a moment without a hold. Then one value is written every 30 s, not
  the whole queue at once. 30 s is a first value, not measured.
- **`settled()` can wait that long for every value in the queue.** Release a
  hold on every way out, failures included.
- **Why a hold and not an idle callback:** workers have no
  `requestIdleCallback`, and a plain timer would fire between a cell's arrival
  and the build that waits for the terrain. Only the app knows when its build
  is done.
- A tab closed before the write loses that cache entry and nothing else.

## Example

```ts
const hold = new WriteHold();
const source = new CachingSource(inner, store, { writeTurn: hold.turn });
const release = hold.hold();
try {
  await buildCity(source);
} finally {
  release();
}
```

## Tests

`deferred-writes.test.ts`: a value held through its write, one write per turn,
a newer value during a write, failed writes and turns, `drop`, a property over
add/pause interleavings, and the hold (two holders, double release, a new hold
before the turn, holds that never leave a gap).
