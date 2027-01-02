# `worker/build-memory.ts`

## Purpose

What a city build costs the worker in memory, for the perf log's `load`
section (`perf=1` only).

## Public API

- `new BuildMemoryLog(readHeap)`, `readHeap` answering the thread's JS heap or
  undefined (`forest-perf.ts` `readHeapMemory`).
  - `start()` reads the heap and returns a function that takes what was built;
    when that holds a part, the heap before and after it is kept. A pass without
    one, or a build that answers `undefined`, changes nothing.
  - `replied(city)` takes the size of that reply, for the largest so far. A call
    of its own because it walks the whole reply: read the clock first.
  - `latest()` is the `MeshBuildMemory` of `protocol.ts`, undefined before the
    first build.
- `buffersOf(value)`: every `ArrayBuffer` behind a plain value, each once, in the order of
  the fields. Also what `mesh-transfer.ts` moves of the details near the camera.
- `bufferBytes(value)`: the bytes of every `ArrayBuffer` behind a plain value,
  each once and whole.

## Invariants & assumptions

- The build rests now and then ([`in-pieces.ts`](in-pieces.ts.md)), so what the
  worker answered meanwhile lies between the two readings too.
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
const stop = log.start();
const city = await buildTheCity();
stop(city);
log.replied(city);
log.latest(); // { heapBefore?, heapAfter?, largestReplyBytes }
```

## Tests

`build-memory.test.ts`: every buffer once however deep, a view's whole buffer,
the readings around the last build with the largest reply kept, passes
without a part, and a browser without a heap reading.
