# `perf-recorder.ts`

## Purpose

Pure, bounded frame-time perf recorder and report builder shared across apps (OsmDemo and future consumers such as the Tour Viewer globe). Records chained frame intervals, unchained burst starts with their draw cost and slowest frame, quality-share changes, and sun steps, and formats a human-readable report ending with a single-line JSON block.

## Public API

- `createRing<T>(capacity)`: bounded FIFO ring with `push`, `items()` (oldest first, copy), and `dropped()`. Throws `RangeError` if `capacity` is not a positive integer.
- `createPerfRecorder(limits?, gapMs = 250): PerfRecorder`
  - `frame(atMs, chained)`: records `[atMs, interval]` for chained frames; starts a burst for unchained or first frames; ignores non-finite or non-increasing timestamps.
  - `drawn(cost)`: records `{ calls, triangles }` for the frame just rendered; attaches the first draw cost to the open burst.
  - `shareChange(change)`: logs a quality-share transition `{ atMs, from, to, mode, averageMs }`.
  - `sunStep(timing)`: logs a timed sun step `{ atMs, gpuWaitMs, stepMs, allTables }`.
  - `snapshot(): PerfTimeline`: returns immutable copies of all rings, drop counts, and running interval totals.
- `sortedPercentile(sortedAsc, q)`: nearest-rank quantile via `percentileOfSorted`, or `undefined` when empty.
- `summarizeFrames(timeline): FrameSummary`: computes `frames`, `retained`, `rawMeanMs`, `longGaps`, `p50Ms`, `p95Ms`, `p99Ms`, and `replayable`.
- `buildPerfReport(input: PerfReportInput): string`: formats the multi-section report (`== Summary ==`, `== Readout ==`, `== Bursts ==`, `== Sun steps ==`, `== Device ==`, `== Settings ==`, `== JSON ==` followed by one JSON line). Callers must supply `title`, `privacyNote`, and `format` so app-specific privacy claims and schema tags never leak across consumers.
- `reportJson(report: string): unknown`: parses the trailing JSON line; normalises CRLF to LF; throws if the marker is missing or JSON is invalid.

## Invariants & assumptions

- Pure and DOM-free: runs in Node without a GPU or browser globals.
- All rings are bounded (default limits: 3000 intervals, 1000 bursts, 500 share changes, 1000 sun steps) and report dropped counts so long sessions never grow without bound.
- Snapshots copy open bursts so later frames never mutate an earlier snapshot.
- Every free-text field in the human-readable sections collapses CR, LF, and tab characters to spaces so untrusted strings cannot forge a `== JSON ==` section.
- Privacy by construction: the module accepts no coordinates, camera positions, tiles, or raw URLs; callers pass only pre-filtered query knobs.

## Examples

```ts
const recorder = createPerfRecorder();
recorder.frame(0, false);
recorder.drawn({ calls: 12, triangles: 3456 });
recorder.frame(16, true);
const report = buildPerfReport({
  title: 'Example perf log',
  privacyNote: 'Contains no location; only the perf knob.',
  format: 'example-perf-log/1',
  nowMs: 1000,
  device,
  settings: { query: { perf: '1' }, governorOn: false, governor: {} },
  timeline: recorder.snapshot(),
  now: {
    share: 1,
    mode: 'off',
    averageMs: 16,
    readout: 'frame 16.0 ms',
    drawCost: { calls: 12, triangles: 3456 },
    inventedTrees: 0,
  },
});
```

## Tests

- `perf-recorder.test.ts`: ring capacity/order/validation, recorder chained vs burst rules, non-increasing timestamps, draw costs, snapshot isolation, lone-gap counting, percentiles, report sections/JSON/custom header, and `reportJson` error/CRLF handling.
- OsmDemo's `perf-log.test.ts` and `perf-log.property.test.ts` cover OsmDemo integration, governor replay, and query-knob privacy properties.
