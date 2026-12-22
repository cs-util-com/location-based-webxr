# `forest-perf.ts`

## Purpose

The perf log's `forests` block: what a phone check reads about the forests, built from the renderer's numbers and the layer's. It is pure, like `woods-readout.ts`: the view hands in the numbers and the lines and JSON are built here, so the block is pinned without a GPU.

## Public API

- `forestsPerfSection({ enabled, state, rung, setting, renderer, layer, knobs, memory })` returns a `PerfSection` (`gps-plus-slam-app-framework/utils/perf-recorder`), printed as `== forests ==` and kept as `sections.forests` in the JSON. It has four lines:
  - the switch, the layer state, the rung, the density (`forestdensity`), the near ring (`forestnear`), how far from the eye the far trees are drawn (`forestfar`) and the crown set (`trees`, with the detail radius in force when it is `detail`). The in-force radius comes straight from `renderer.detailM` (or a dash / `null` when there is no renderer); the JSON keeps the asked radius as `detailM` and the one in force as `detailInForceM`;
  - the near and far tiles, the near trees and stand-ins drawn, the near crowns' vertices and how many instances they submit in close-up crowns (not a part of the near trees: the close lists are sorted from an eye that may lag by `FOREST_DETAIL_STEP_M`, so a close tree within that of its near hand-off is submitted and drawn by no ring), the draw calls and the GPU bytes, or dashes before the renderer exists or while it is hidden;
  - the generation count with its p50 and p95, the time to the first near trees, the worker cache, and the requests and pending tiles;
  - the JS heap, or a dash where the browser does not report it.
- `mb(bytes)`: bytes as MB with one decimal (2^20 bytes); `perf-log.ts`'s
  `load` section uses it too.
- `readHeapMemory(performance)`: Chrome's `performance.memory` as `{ usedBytes, totalBytes, limitBytes }`, or undefined when it is missing or incomplete.
- `HeapMemory`, `ForestsPerfInput`.

## Invariants & assumptions

- **`firstNearMs`** records when the renderer accepts the first tile that holds a tree and whose box comes within the near ring's radius (`forestnear`) of the initial target. The tree itself can stand farther away. Other tiles can still be pending. The JSON value stays `null` until that first handoff, even if the layer reports `ready`. Logs from before this definition are not comparable: there the clock was read only once every tile of that ring was drawn.
- **No location reaches the block.** Its inputs carry no position and no tile key, so it keeps the report's privacy promise (`perf-log.ts`).
- **Every unknown number is a dash in the lines and `null` in the JSON**, never 0, so a reader can tell "not measured" from "none".
- **The percentiles** are the framework's `percentileOfSorted`, over the built tiles only. A cached or re-heighted reply is not a generation.

## Examples

```ts
const section = forestsPerfSection({
  enabled: true,
  state: "ready",
  rung: 0,
  setting: meter.setting(),
  renderer: renderer.stats(camera),
  layer: layer.stats(),
  knobs: {
    densityPerHa,
    nearM: knobs.forestNearM,
    farM: knobs.forestFarM,
    crowns: knobs.forestCrowns,
    detailM: knobs.forestDetailM,
  },
  memory: readHeapMemory(performance),
});
```

## Tests

`forest-perf.test.ts`:

- the switch, the rung, the tiles, the trees, the generation times and the memory;
- the forests off and no memory, as dashes and nulls;
- the detail set named with its radius, its close trees and the near vertices;
- the close ring in force read from `renderer.detailM` (and dash / `null` when `renderer` is undefined), with the asked and the in-force radius in the JSON;
- Chrome's heap numbers read, and nothing read elsewhere.

The e2e in `playwright-tests/woods-perf.spec.js` ("perf=1 downloads a perf log").
