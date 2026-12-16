# `worker/build-memory.ts`

## Purpose

What a city build costs the worker in memory, for the perf log's `load`
section (`perf=1` only).

## Public API

- `new BuildMemoryLog(readHeap)`, `readHeap` answering the thread's JS heap or
  undefined (`forest-perf.ts` `readHeapMemory`).
  - `around(build)` runs `build`, returns what it returns, and when that holds a
    part keeps the heap before and after it. A pass without one, or a build that
    answers `undefined`, changes nothing.
  - `replied(city)` takes the size of that reply, for the largest so far. A call
    of its own because it walks the whole reply: read the clock first.
  - `latest()` is the `MeshBuildMemory` of `protocol.ts`, undefined before the
    first build.
- `bufferBytes(value)`: the bytes of every `ArrayBuffer` behind a plain value,
  each once and whole.

## Invariants & assumptions

- The build is synchronous, so nothing else of the worker runs between the two
  readings.
- **The readings miss the peak inside a build**, which is what can end a tab.
- **Chrome offers `performance.memory` on the page only**, not in a worker
  (checked in Chromium 153), so there the heap figures are absent and the reply's
  size is the figure that is left. On the page it does count typed arrays.
- The size counts buffers only. Trees, furniture and markers cross as plain
  objects, whose size no browser tells.
- `bufferBytes` walks the whole reply, so it runs only when the page asked for
  memory. It expects plain data without cycles, as a reply is.

## Examples

```ts
const log = new BuildMemoryLog(() => readHeapMemory(performance));
const city = log.around(() => buildTheCity());
log.replied(city);
log.latest(); // { heapBefore?, heapAfter?, largestReplyBytes }
```

## Tests

`build-memory.test.ts`: every buffer once however deep, a view's whole buffer,
the readings around the last build with the largest reply kept, passes
without a part, and a browser without a heap reading.
