# `perf-recorder.ts`

## Purpose

Pure, bounded frame-time perf recorder and report builder shared across apps (OsmDemo and future consumers such as the Tour Viewer globe). Records chained frame intervals, unchained burst starts with their draw cost and slowest frame, quality rung changes with the setting each moved to, and sun steps, and formats a human-readable report ending with a single-line JSON block.

### How this differs from `utils/frame-run.ts`

`utils/frame-run.ts` aggregates one bounded measurement run into a fixed-bin frame-time histogram, an event attribution join, and top-N worst frames, with idle refresh-rate calibration. `perf-recorder.ts` records a continuous session's chained frame intervals, unchained burst starts with per-frame draw costs, quality rung transitions, and sun steps as a replayable timeline with a text-and-JSON report.

## Public API

- `createRing<T>(capacity)`: bounded FIFO ring with `push`, `items()` (oldest first, copy), and `dropped()`. Throws `RangeError` if `capacity` is not a positive integer.
- `createPerfRecorder(limits?, gapMs = 250): PerfRecorder`
  - `frame(atMs, chained, judged = true)`: records `[atMs, interval]` for chained frames; starts a burst for unchained or first frames; ignores non-finite or non-increasing timestamps. `judged` false says that the governor does not get this interval (something else than what it governs took part in the frame): the interval is recorded as it was and counted in `unjudgedIntervals`, as the entries do not say which they are.
  - `drawn(cost)`: records `{ calls, triangles }` (`DrawCost` from `utils/draw-cost`) for the frame just rendered; attaches the first draw cost to the open burst.
  - `rungChange(change)`: logs a rung transition `{ atMs, from, to, setting, mode, averageMs }`; `setting` (numbers by name) is what the rung draws, copied so a later change to the caller's object does not rewrite the log.
  - `startOver()`: logs that the governor forgets its verdicts at the next frame: the time of the last recorded frame, or `null` before the first. A replay calls its own governor's fresh start between that frame and the one after.
  - `sunStep(timing)`: logs a timed sun step `{ atMs, gpuWaitMs, stepMs, allTables }`. Because a sky readback waits for the GPU to finish everything queued before it, the caller first waits with a 1x1 readback of its own and times the two apart: `gpuWaitMs` is the wait for the frame in flight, `stepMs` is the step's own work (sky tables, readback, bake, copies), and `allTables` is whether every sky table was rebuilt.
  - `snapshot(): PerfTimeline`: returns immutable copies of all rings, drop counts, and running interval totals.
- `sortedPercentile(sortedAsc, q)`: nearest-rank quantile via `percentileOfSorted`, or `undefined` when empty.
- `summarizeFrames(timeline, governorOn = true): FrameSummary`: computes `frames`, `retained`, `rawMeanMs`, `longGaps`, `p50Ms`, `p95Ms`, `p99Ms`, and `replayable`. `replayable` is false once a ring dropped an entry, with an unjudged interval while the governor is on (a replay would judge it; a governor that is off judges nothing), or with a time finer than 0.1 ms; the report names the first of these that holds (for unjudged intervals `frame times kept from the governor: N; a replay would judge them`). `buildPerfReport` passes its `settings.governorOn`.
- `buildPerfReport(input: PerfReportInput): string`: formats the multi-section report (`== Summary ==`, `== Readout ==`, the caller's own sections, `== Bursts ==`, `== Sun steps ==`, `== Device ==`, `== Settings ==`, `== JSON ==` followed by one JSON line). Callers must supply `title`, `privacyNote`, and `format` so app-specific privacy claims and schema tags never leak across consumers.
- `reportJson(report: string): unknown`: parses the trailing JSON line; normalises CRLF to LF; throws if the marker is missing or JSON is invalid. It checks no format version; a reader that relies on the shape checks `format` first (OsmDemo's `readPerfReportJson`).
- `PerfReportInput.sections` (optional): the caller's own sections by name, each `{ lines, json }` (`PerfSection`). Each prints as `== name ==` and its lines after the readout; a line break inside a line is flattened, so no section can fake another. The JSON keeps each section's `json` under `sections.<name>` (an empty object without any). OsmDemo passes its `forests` block this way.
- The report's summary names the rung, its mode and its setting (`forests rung 1 (thinned) · nearM 250, farDensity 0.5, share 1 · governor average 41.0 ms`) and counts the rung changes; the JSON carries `now.rung`, `now.setting` and `timeline.rungChanges` / `droppedRungChanges`, `timeline.startOvers` / `droppedStartOvers` and `timeline.unjudgedIntervals`.

### Woods-only fields currently carried in the report

The report currently retains OsmDemo's forest-specific fields (`now.rung`, `now.setting`, `now.mode`, `now.inventedTrees`, `settings.governorOn`, `now.shadows`, and `sunSteps` / `== Sun steps ==`). The caller-supplied sections (`sections`) are the seam for that split; moving these fields onto it is tracked in `GpsPlusSlamJs_AppFramework/docs/2026-12-08-1325-perf-recorder-split-followup.md` as the first step before a second consumer uses this module.

## Invariants & assumptions

- Pure and DOM-free: runs in Node without a GPU or browser globals.
- **The draw cost tells a zoom-out from a long frame.** A steady slow stretch with a high triangle count at its burst's start or slowest frame is the scene's cost; one long interval after a cheap frame is a hitch. Recording it costs one comparison per chained frame and one small object per burst.
- **Bounded rings and size budgets.** Default limits are 3000 intervals, 1000 bursts, 500 rung changes, 100 fresh starts, and 1000 sun steps, and every ring reports how many older entries were dropped so long sessions stay small: a full ring of 3000 intervals is about 50 kB of JSON, and a burst with its two draw costs is about 135 bytes, so the 1000-burst ring is the largest at about 135 kB.
- Snapshots copy open bursts so later frames never mutate an earlier snapshot.
- Every free-text field in the human-readable sections collapses CR, LF, and tab characters to spaces so untrusted strings cannot forge a `== JSON ==` section.
- **Privacy.** The caller filters what it passes; the module adds nothing of location. In OsmDemo, property tests put a sentinel under another query key and assert it never reaches the built report, and assert that the knobs read from any query are exactly the three allowed keys so adding a fourth fails a test.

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
    rung: 0,
    setting: { nearM: 400, farDensity: 1, share: 1 },
    mode: 'off',
    averageMs: 16,
    readout: 'frame 16.0 ms',
    drawCost: { calls: 12, triangles: 3456 },
    inventedTrees: 0,
  },
});
```

## Tests

- `perf-recorder.test.ts`: ring capacity/order/validation, recorder chained vs burst rules, non-increasing timestamps, draw costs, snapshot isolation, lone-gap counting, percentiles, report sections/JSON/custom header, the caller's own sections (after the readout, flattened lines, JSON by name), rung changes with their setting (copied) in the summary and JSON, replayable false once the rung-change ring drops one, fresh starts with the frame before them (and replayable false once one is dropped), unjudged intervals counted with the replayable flag and its reason with the governor on and off, and `reportJson` error/CRLF handling.
- OsmDemo's `perf-log.test.ts` and `perf-log.property.test.ts` cover OsmDemo integration, governor replay, and query-knob privacy properties.
