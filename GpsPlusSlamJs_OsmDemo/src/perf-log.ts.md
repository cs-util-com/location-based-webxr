# `perf-log.ts`

## Purpose

OsmDemo's `?perf=1` perf log: wires the framework's shared `perf-recorder.ts` (`gps-plus-slam-app-framework/utils/perf-recorder`) to the woods governor's gap threshold (`WOODS_GOVERNOR.gapMs`) and restricts URL query capture to the nineteen OsmDemo knobs (`woodsauto`, `treeform`, `perf`, `forestdensity`, `forestnear`, the crown set's `trees` and `treedetail`, the ground's `ground`, `paintoct`, `paintamp`, `paintscale`, `paintsun`, `pr`, the hands-off orbit's length `orbit` and ground switch `groundswitch`, and the look's `ao`, `scheme` and `forests`, and the neighbour ring's `ring`). The forests' own block (`forest-perf.ts`) reaches the report as the framework's `sections.forests`. The DOM half is `perf-log-panel.ts`.

## Public API

- `createPerfRecorder(limits?, gapMs = WOODS_GOVERNOR.gapMs)`: creates the framework's `PerfRecorder` defaulting to the woods governor's gap threshold.
- `buildPerfReport(input: PerfReportInput): string`: wraps the framework's `buildPerfReport` with OsmDemo's `title` (`"OsmDemo perf log (woods governor)"`), `privacyNote` (declaring that only the nineteen knobs are kept from the URL), and `format` (`OSMDEMO_FORMAT`, `"osmdemo-perf-log/3"`: the rung and its forest setting; format 2 logged the woods' share).
- `type PerfReportInput`: `Omit<FrameworkPerfReportInput, "title" | "privacyNote" | "format">`.
- `readPerfReportJson(report)`: the framework's `reportJson`, then a check that `format` is `OSMDEMO_FORMAT`; throws for another version (a format 2 file has `share` where this one has `rung`), a missing format or a missing or broken JSON block. It is the documented reader of an OsmDemo perf log; it has no production caller yet (the tests read logs through it).
- `pickQueryKnobs(search)`: returns the nineteen knobs (`woodsauto`, `treeform`, `perf`, `forestdensity`, `forestnear`, `trees`, `treedetail`, `ground`, `paintoct`, `paintamp`, `paintscale`, `paintsun`, `pr`, `orbit`, `groundswitch`, `ao`, `scheme`, `forests`, `ring`) as raw strings or `null`, and drops every other query parameter.
- `orbitPerfSection(marks: OrbitMarks): PerfSection`: the report's `orbit` section, present once an orbit started: `seconds`, the first frame's time (`startedAtMs`), the cue's (`cueAtMs`, the `groundswitch` switch), the end's (`endedAtMs`) and how it ended (`end`: `done`, or `stopped` when the user took the camera), on the frames' clock rounded to the 0.1 ms grid, with a line that says `not started`, `still running`, or a stop before its first frame when so. Why marks and not the bursts: a burst starts with an unchained frame after a pause, and the orbit's first frame need not be one (forest tiles or a sun step may already chain frames), so the bursts do not show the turn's window; these do. The ground switch is also in the `ground` section's `changes`. The JSON only grows a section, so the format stays 3.
- `type OrbitMarks`: `{ seconds, startedAtMs?, cueAtMs?, endedAtMs?, end? }`, kept by `building-view.ts`.
- `loadPerfSection(marks: LoadMarks, pageHeap: Pick<HeapMemory, "usedBytes" | "totalBytes"> | undefined): PerfSection`: the report's `load` section, written with `perf=1` with or without the ring: the time of the frame that first drew the centre with its draws and triangles, the ring's state (`ring off`, `ring loading` with held of wanted cells, or the time of the frame that drew the settled ring with its cells and draws; `building-view.ts` stamps both times in the frame that takes the cost), the page's JS heap and the worker's memory as the page last heard it. The memory API is named in the line and the JSON (`memoryApi: "performance.memory"`): Chrome only, one thread's JS heap, no GPU memory; the worker's heap reads `- (not offered in the worker)` where the browser does not give it there, and the features held by the index and the ring stand in as a measure every browser can give. `measureUserAgentSpecificMemory` is not used: it needs a cross-origin isolated page. Times are on the page's clock from page start; the JSON keeps only the marks that were set, plus `pageHeap` and `worker` (`null` when absent).
- `type LoadMarks`: `{ ring, centreDrawnAtMs?, centreDrawCost?, ringSettledAtMs?, ringDrawCost?, ringCells?, worker? }`, kept by `building-view.ts` (`noteLoad`).
- `type QueryKnobs`: readonly record of those nineteen keys to `string | null`.
- `groundPerfSection(ground: GroundInUse): PerfSection`: the report's `ground` section, the displacement and appearance (together the picker's mode), the paint's octaves, amplitude, largest cell and sun weight as the uniforms hold them, `ao` (`"on"` or `"off"`: whether the ambient occlusion pass runs, the view's `data-ao`; off with `ao=off`, the light dialog's box, or under GPU displacement), the renderer's pixel ratio after the cap, and `pixelRatioCap` (`{ cap, source }` from `url-state.ts` `pixelRatioCap`, the source `pr`, `coarse-pointer` or `default`), as the lines `ao on` and `pixel ratio 1.5 · cap 1.5 (coarse-pointer)`, plus `changes`: each switch of the ground or the AO since boot (`atMs`, displacement, appearance, `ao`), listed under a line that warns the frames before the last change ran another setting; `building-view.ts` adds it on every export.
- `noteGroundChange(changes, change)` and `GROUND_CHANGES_KEPT` (16): the view appends each switch of the picker, and each switch of the AO box that flipped the pass drawn (`setAmbientOcclusion` returns true; never under GPU displacement), with the displacement, appearance and `ao` after it, and keeps only the newest, as either can be clicked all session. The section's `ao` is the state at export, so a switch is what dates it. The JSON shape only grows a section, so the format stays 3.
- `type PerfRecorder`: re-exported from `gps-plus-slam-app-framework/utils/perf-recorder` for `building-view.ts` and `woods-readout.ts`.

## Invariants & assumptions

- Pure and DOM-free: runs in Node without a GPU.
- **Replayable by construction.** The recorder accepts exactly the frames the governor counts, and the JSON keeps `settings.governorOn` (the governor's `auto`), every burst start, and every interval. Replaying them in time order through a fresh `createWoodsGovernor({ auto })` gives the logged rung changes, setting, mode and average included, while `replayable` is true; exact for times on the 0.1 ms grid, within the rounding otherwise (and then `replayable` says no).
- **Privacy.** `pickQueryKnobs` reads only the nineteen knobs above (five to eleven on purpose: a painted-ground log must say which mode, noise and pixel ratio cap it measured; `orbit` the twelfth, so a hands-off sample says how long its orbit ran; `groundswitch` the thirteenth, so a sample that switched the ground mid orbit says when; `trees` and `treedetail`, so a detail-crowns log says which crown set and radius it measured; `ao`, `scheme` and `forests`, as each changes a frame's per-pixel or per-tree work and none holds a place; `ring`, the last, as it doubles the drawn city). The load marks are times, draw counts, byte counts and feature counts only. The orbit's marks are times only. The camera's heading and tilt (`cyaw`, `cpitch`) stay out like the rest of the view; no coordinates, camera position, tile or cell ids, or other query parameters reach the report.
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

- `perf-log.test.ts`: ring order and drop count, recorder chained/burst/gap/draw-cost/sun-step rules, rung changes with their setting, nearest-rank percentiles, `pickQueryKnobs` (the nineteen knobs, the place, camera, heading, tilt and site dropped), the `ground` section in the lines and the JSON (with and without changes, an AO switch with its time, and the `ao` and cap lines swept over on/off, the three sources and a device ratio below and above the cap), `noteGroundChange`'s cap, `orbitPerfSection` (the window and cue, not started, still running, stopped), `loadPerfSection` (with the ring settled and every memory figure; without the ring and without memory APIs), report sections/JSON/rounding/shadows, the rung and setting in the summary and JSON, and `readPerfReportJson` (CRLF, no JSON block, and refusing format 2, another app's format and an unversioned block).
- `perf-log.property.test.ts`: ring bounds, interval positivity, percentile monotonicity, exact nineteen-knob extraction, privacy sentinel exclusion, governor replay equivalence, and JSON parseability.
- `playwright-tests/scene-3d.spec.js` ("perf=1 downloads a perf log with every section and no location"): real button click, dated `.json` download, the sections a boot without `orbit` writes present (`orbit` appears only once an orbit started): the `forests` block, off in the suite, the `ground` block with the default mode's displacement and appearance, `ao` on and the desktop's default cap 2, and the `load` block with the ring off and a number for the centre's first draw, no location, the woods' five knobs on the query line, format 3, and measured burst draw cost. "orbit=5 with a pinned heading and tilt fills the perf log's intervals hands off": an untouched page with `orbit=5` logs chained intervals and `orbit=5`, and no heading or tilt. "groundswitch=3 switches the ground to painted while the orbit runs, and the log marks it": the switch reaches the material during `running`, and the log carries `groundswitch=3`, the `orbit` section's window with the cue inside it, and the switch in `ground.changes` inside the window. "perf=1 lists a switch of the light dialog's ao box with its time": turning the box off after boot leaves `ao` off and one entry in `ground.changes` with `ao` off.
