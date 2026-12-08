# `perf-log.ts`

## Purpose

OsmDemo's `?perf=1` perf log: wires the framework's shared `perf-recorder.ts` (`gps-plus-slam-app-framework/utils/perf-recorder`) to the woods governor's gap threshold (`WOODS_GOVERNOR.gapMs`) and restricts URL query capture to the three OsmDemo knobs (`woodsauto`, `treeform`, `perf`). The DOM half is `perf-log-panel.ts`.

## Public API

- `createPerfRecorder(limits?, gapMs = WOODS_GOVERNOR.gapMs)`: creates the framework's `PerfRecorder` defaulting to the woods governor's gap threshold.
- `buildPerfReport(input: PerfReportInput): string`: wraps the framework's `buildPerfReport` to supply OsmDemo's default `title` (`"OsmDemo perf log (woods governor)"`), `privacyNote` (declaring that only `woodsauto`, `treeform`, and `perf` are kept from the URL), and `format` (`"osmdemo-perf-log/2"`).
- `type PerfReportInput`: the framework's `PerfReportInput` with `title`, `privacyNote`, and `format` optional.
- `pickQueryKnobs(search)`: returns `{ woodsauto, treeform, perf }` as raw strings or `null`, and drops every other query parameter.
- `type QueryKnobs`: readonly record of the three query knobs (`"woodsauto" | "treeform" | "perf"`) to `string | null`.
- Re-exports from `gps-plus-slam-app-framework/utils/perf-recorder`: `createRing`, `percentile` (`sortedPercentile`), `reportJson`, `summarizeFrames`, and the types `PerfLogLimits` and `PerfRecorder`.

## Invariants & assumptions

- Pure and DOM-free: runs in Node without a GPU.
- **Privacy.** `pickQueryKnobs` reads only `woodsauto`, `treeform`, and `perf`; no coordinates, camera position, tile or cell ids, or other query parameters reach the report.
- **Not store state.** The recorder is a bounded diagnostic buffer local to `BuildingView`, created only when `?perf=1` is set.

## Examples

```ts
const recorder = createPerfRecorder();
const meter = createWoodsMeter(auto, recorder);
const text = buildPerfReport({
  nowMs: performance.now(),
  device,
  settings: {
    query: pickQueryKnobs(window.location.search),
    governorOn: auto,
    governor: WOODS_GOVERNOR,
  },
  timeline: recorder.snapshot(),
  now,
});
```

## Tests

- `perf-log.test.ts`: ring order and drop count, recorder chained/burst/gap/draw-cost/sun-step rules, nearest-rank percentiles, `pickQueryKnobs`, report sections/JSON/rounding/shadows, and `reportJson`.
- `perf-log.property.test.ts`: ring bounds, interval positivity, percentile monotonicity, exact three-knob extraction, privacy sentinel exclusion, governor replay equivalence, and JSON parseability.
- `playwright-tests/scene-3d.spec.js` ("perf=1 downloads a perf log with every section and no location"): real button click, dated `.json` download, every section present, no location, format 2, and measured burst draw cost.
