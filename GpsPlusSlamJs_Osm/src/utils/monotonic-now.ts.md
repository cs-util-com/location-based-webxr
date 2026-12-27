# `monotonic-now.ts`

## Purpose

The **one** clock in `GpsPlusSlamJs_Osm` for durations, pauses and deadlines
that start and end on this device.

## Public API

- `monotonicNow(): number` - `performance.now()`, or `Date.now()` in a runtime
  without the `performance` global. Never throws.

## Invariants & assumptions

- **Which clock to take:**
  - a duration, a pause or a deadline counted from now: this one. Phones correct
    their time in the middle of a walk, which makes a duration on the wall clock
    negative or huge and a wait as long as the correction;
  - a point in time that is stored, shown, or compared with a server's: the wall
    clock (`Date.now()`), because this one starts anew with every page.
- Only differences mean anything, and only within one page or worker: each has
  its own zero point.
- In some browsers it stands still while the device sleeps, so a wait can last
  longer than its number says, never shorter.
- With the fallback a duration can still be negative, so callers subtract with
  `elapsedMs` (`source/osm-data-source.ts`), which floors it at zero.

## Example

```ts
const startedAt = monotonicNow();
await work();
const tookMs = elapsedMs(startedAt, monotonicNow());
```

## Tests

`monotonic-now.test.ts`: a wall clock that jumps, a runtime without
`performance`, and that no other production file of the package reads
`performance.now`.
