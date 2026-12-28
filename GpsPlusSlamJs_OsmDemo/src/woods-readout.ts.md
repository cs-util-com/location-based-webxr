# `woods-readout.ts`

## Purpose

The woods governor's link knobs and its `?perf=1` frame readout for OsmDemo: the knobs that switch the phone's automatic forest thinning off and pick the tree form, and a line showing the frame time and what the governor did: the rung on the forests' ladder (`osm-h3/three` `forestRung`) and its setting. Pure apart from the governor it wraps: the view supplies the times and counts, the sentence is built here, so it is pinned without a GPU.

## Public API

- `readWoodsKnobs(search, coarsePointer)` returns `{ auto, treeForm, perf, forestDensityPerHa, forestNearM, forestFarM, forestReachM, forestCrowns, forestDetailM }`:
  - `auto`: a coarse pointer (a phone) and not `woodsauto=off`.
  - `treeForm`: the form `treeform=trunk` or `treeform=crown` names, otherwise `"trunk"` on a computer and `"crown"` on a coarse pointer, where the trunks' frame time is unmeasured (an unknown value opens that default).
  - `perf`: `perf=1`.
  - `forestDensityPerHa`: `forestdensity` in (0, 2000], otherwise undefined (the tile generator's default).
  - `forestNearM`: `forestnear` from 50 to 2500 m (the smallest `forestreach`), otherwise `FOREST_NEAR_M` (1440 m).
  - `forestFarM`: `forestfar`, how far from the eye the stand-ins are drawn, from 2500 m (the longest `forestnear`, as the renderer throws on an edge inside the near ring) to 10,000 m, otherwise `FOREST_DRAW_M` (4800 m). It brings no more tiles.
  - `forestReachM`: `forestreach`, how far around the camera's target forest tiles are asked for, from 2500 to 4800 m, otherwise `FOREST_FAR_M` (3500 m). At 4800 m the tiles of a place that is all forest still fit the worker's 8 MB cache.
  - `forestCrowns`: `"plain"` (the plain crowns, for a comparison) for `trees=plain`, otherwise `"detail"`, the default look (an unknown value opens the default).
  - `forestDetailM`: `treedetail` from 10 to 2500 m, otherwise `FOREST_DETAIL_M` (1200 m).
- `forestSetting(rung, nearM)`: what a rung draws with the full forests' near ring `nearM`: rung 0 takes `nearM`, every lower rung keeps its own rings but no near ring wider than `nearM`.
- `createFrameWindow(windowMs = 10000)`: `add(atMs, ms)` keeps the intervals of the last `windowMs` (non-positive or non-finite ignored); `p95()` is the nearest-rank 95th percentile (the framework's `percentileOfSorted`, `gps-plus-slam-app-framework/utils/percentile`), undefined while empty.
- `describeWoodsReadout({ averageMs, p95Ms, rung, setting, mode, inventedTrees, drawCost })`: one line, e.g. `frame 61.2 ms · p95 88.0 ms · forests rung 2 (thinned) · near 250 m, far 50 %, share 100 % · 1,234 invented trees · 120 draws / 456,789 tri`; `-` for an unmeasured time, the cost dropped while unmeasured (`describeDrawCost`).
- `createWoodsMeter(auto, recorder?, nearM = FOREST_NEAR_M)`: what `building-view.ts` holds. The optional `recorder` (`perf-log.ts`, only with `?perf=1`) receives every frame and every rung change with its setting and the governor's mode and average just after it.
  - `frame(atMs, chained, globes = false)`: feeds the library's `createWoodsGovernor`, on a ladder as long as `FOREST_RUNGS`, and the window; `globes` says that the frame just measured was the globe's, so both take it as unchained while the recorder keeps the real flag and counts it as unjudged (with `auto` the log then says that it does not replay); returns the rung when the governor just moved it, otherwise undefined.
  - `startOver()`: the governor's fresh start (`osm-h3` `woods-governor.ts`), for when the page's first load has settled. The next `frame` returns rung 0 if the load had thinned the forests; `startOver()` then returns true, so that a page at rest asks for that frame, else false. The perf log lists where it happened (`timeline.startOvers`), and a thinned forest's return as a change to rung 0 in mode `full` with no average.
  - `rung()`, `setting()`: the current rung and what it draws (`forestSetting` with the meter's `nearM`).
  - `describe(inventedTrees, drawCost)`: the readout line.
  - `state()`: the governor's state now (`rung`, `mode`, `averageMs`), for the perf log.

## Invariants & assumptions

- The knobs are read-only boot overrides (`url-state.ts` header): read once in `main.ts`, never written back, no app control.
- Only a chained frame's interval enters the percentile, the same rule as the governor's: the first frame of a burst follows an idle pause.
- **The globe's frames judge no forest.** A slow globe would thin the city's trees, or, as that buys nothing, rest the governor for 300 s. While the globe is on screen the readout's frame time and p95 therefore stand still.
- `frame` returns a rung only on a change, so the view never re-applies an unchanged one (which would re-sort the trunk form's trees every drag frame).
- **The rung goes to the forests**: `building-view.ts` hands a moved rung's setting to the forest renderer (`view-forests.ts`); the meter itself draws nothing.
- **`forestnear` never widens a lower rung**: each step down still shrinks or keeps the near ring. `treedetail=300&forestnear=400` asks for the rings of rung 1, so there the first step down changes nothing and the phone only spends one verdict on it; with `woodsauto=off` it holds that picture on any device.
- With `auto` false the rung never moves, and the frame time and p95 are still measured, so a desktop readout shows numbers too.

## Examples

```ts
const knobs = readWoodsKnobs(
  location.search,
  matchMedia("(pointer: coarse)").matches,
);
const meter = createWoodsMeter(knobs.auto);
// in the frame callback, before the render:
if (meter.frame(timestamp, chained) !== undefined) {
  forests.setRung(meter.setting());
}
// after the render:
readout.textContent = meter.describe(inventedTrees, drawCost);
```

## Tests

`woods-readout.test.ts`: the knobs (coarse pointer, `woodsauto=off`, unknown tree forms, `perf=1` among other keys, `forestdensity`, `forestnear`, `forestfar`, `forestreach` and `treedetail` with their out-of-range fallbacks, the detail crowns unless the exact `trees=plain`); `forestSetting` capping the lower rungs' rings; the p95 over the last 10 s and invalid intervals; the readout line with and without measurements; the meter reporting one rung change, walking the whole forest ladder and back, handing the view the `forestnear` ring at rung 0, never moving with auto off while still reading the frame time, leaving an idle pause out, returning rung 0 with the next frame after it starts over, and asking for that frame only while thinned; the meter feeding a perf recorder its frames and the rung change with its setting, and recording a step down and the step back up. The e2e in `playwright-tests/woods-perf.spec.js` ("the woods governor's frame readout").
