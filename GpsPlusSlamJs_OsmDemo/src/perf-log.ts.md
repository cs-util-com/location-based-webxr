# `perf-log.ts`

## Purpose

OsmDemo's `?perf=1` perf log: wires the framework's shared `perf-recorder.ts` (`gps-plus-slam-app-framework/utils/perf-recorder`) to the woods governor's gap threshold (`WOODS_GOVERNOR.gapMs`) and restricts URL query capture to the five OsmDemo knobs (`woodsauto`, `treeform`, `perf`, `forestdensity`, `forestnear`). The forests' own block (`forest-perf.ts`) reaches the report as the framework's `sections.forests`. The DOM half is `perf-log-panel.ts`.

## Public API

- `createPerfRecorder(limits?, gapMs = WOODS_GOVERNOR.gapMs)`: creates the framework's `PerfRecorder` defaulting to the woods governor's gap threshold.
- `buildPerfReport(input: PerfReportInput): string`: wraps the framework's `buildPerfReport` with OsmDemo's `title` (`"OsmDemo perf log (woods governor)"`), `privacyNote` (declaring that only the five knobs are kept from the URL), and `format` (`OSMDEMO_FORMAT`, `"osmdemo-perf-log/3"`: the rung and its forest setting; format 2 logged the woods' share).
- `type PerfReportInput`: `Omit<FrameworkPerfReportInput, "title" | "privacyNote" | "format">`.
- `readPerfReportJson(report)`: the framework's `reportJson`, then a check that `format` is `OSMDEMO_FORMAT`; throws for another version (a format 2 file has `share` where this one has `rung`), a missing format or a missing or broken JSON block. It is the documented reader of an OsmDemo perf log; it has no production caller yet (the tests read logs through it).
- `pickQueryKnobs(search)`: returns `{ woodsauto, treeform, perf, forestdensity, forestnear }` as raw strings or `null`, and drops every other query parameter.
- `type QueryKnobs`: readonly record of the five query knobs (`"woodsauto" | "treeform" | "perf" | "forestdensity" | "forestnear"`) to `string | null`.
- `type PerfRecorder`: re-exported from `gps-plus-slam-app-framework/utils/perf-recorder` for `building-view.ts` and `woods-readout.ts`.

## Invariants & assumptions

- Pure and DOM-free: runs in Node without a GPU.
- **Replayable by construction.** The recorder accepts exactly the frames the governor counts, and the JSON keeps `settings.governorOn` (the governor's `auto`), every burst start, and every interval. Replaying them in time order through a fresh `createWoodsGovernor({ auto })` gives the logged rung changes, setting, mode and average included, while `replayable` is true; exact for times on the 0.1 ms grid, within the rounding otherwise (and then `replayable` says no).
- **Privacy.** `pickQueryKnobs` reads only `woodsauto`, `treeform`, `perf`, `forestdensity` and `forestnear`; no coordinates, camera position, tile or cell ids, or other query parameters reach the report.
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

- `perf-log.test.ts`: ring order and drop count, recorder chained/burst/gap/draw-cost/sun-step rules, rung changes with their setting, nearest-rank percentiles, `pickQueryKnobs`, report sections/JSON/rounding/shadows, the rung and setting in the summary and JSON, and `readPerfReportJson` (CRLF, no JSON block, and refusing format 2, another app's format and an unversioned block).
- `perf-log.property.test.ts`: ring bounds, interval positivity, percentile monotonicity, exact five-knob extraction, privacy sentinel exclusion, governor replay equivalence, and JSON parseability.
- `playwright-tests/scene-3d.spec.js` ("perf=1 downloads a perf log with every section and no location"): real button click, dated `.json` download, every section present (the `forests` block included, off in the suite), no location, the five knobs on the query line, format 3, and measured burst draw cost.
