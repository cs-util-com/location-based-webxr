# `woods-readout.ts`

## Purpose

The woods governor's link knobs and its `?perf=1` frame readout for OsmDemo: the knobs that switch the phone's automatic forest thinning off and pick the tree form, and a line showing the frame time and what the governor did: the rung on the forests' ladder (`osm-h3/three` `forestRung`) and its setting. Pure apart from the governor it wraps: the view supplies the times and counts, the sentence is built here, so it is pinned without a GPU.

## Public API

- `readWoodsKnobs(search, coarsePointer)` returns `{ auto, treeForm, perf }`:
  - `auto`: a coarse pointer (a phone) and not `woodsauto=off`.
  - `treeForm`: `"trunk"` for `treeform=trunk`, otherwise `"crown"` (an unknown value opens the default).
  - `perf`: `perf=1`.
- `createFrameWindow(windowMs = 10000)`: `add(atMs, ms)` keeps the intervals of the last `windowMs` (non-positive or non-finite ignored); `p95()` is the nearest-rank 95th percentile (the framework's `percentileOfSorted`, `gps-plus-slam-app-framework/utils/percentile`), undefined while empty.
- `describeWoodsReadout({ averageMs, p95Ms, rung, setting, mode, inventedTrees, drawCost })`: one line, e.g. `frame 61.2 ms · p95 88.0 ms · forests rung 1 (thinned) · near 250 m, far 50 %, share 100 % · 1,234 invented trees · 120 draws / 456,789 tri`; `-` for an unmeasured time, the cost dropped while unmeasured (`describeDrawCost`).
- `woodsShare(setting)`: the old invented woods' share at a rung's setting, `farDensity x share` (1, 0.5, 0.25, 0.0625 over the four rungs), until the forests replace those woods.
- `createWoodsMeter(auto, recorder?)`: what `building-view.ts` holds. The optional `recorder` (`perf-log.ts`, only with `?perf=1`) receives every frame and every rung change with its setting and the governor's mode and average just after it.
  - `frame(atMs, chained)`: feeds the library's `createWoodsGovernor`, on a ladder as long as `FOREST_RUNGS`, and the window; returns the rung when the governor just moved it, otherwise undefined.
  - `rung()`, `setting()`: the current rung and what it draws.
  - `woodsShare()`: the old woods' share at the current rung.
  - `describe(inventedTrees, drawCost)`: the readout line.
  - `state()`: the governor's state now (`rung`, `mode`, `averageMs`), for the perf log.

## Invariants & assumptions

- The knobs are read-only boot overrides (`url-state.ts` header): read once in `main.ts`, never written back, no app control.
- Only a chained frame's interval enters the percentile, the same rule as the governor's: the first frame of a burst follows an idle pause.
- `frame` returns a rung only on a change, so the view never re-applies an unchanged one (which would re-sort the trunk form's trees every drag frame).
- **Every rung thins the old woods**: until the forests are drawn, the rung's `farDensity x share` is the old woods' share, so the bottom rung draws 6.25 % of them (the 3-rung woods ladder stopped at 25 %). The trees, not the woods, are what the ladder was designed for.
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
  applyWoodsShare(group.children, meter.woodsShare());
}
// after the render:
readout.textContent = meter.describe(inventedTrees, drawCost);
```

## Tests

`woods-readout.test.ts`: the knobs (coarse pointer, `woodsauto=off`, unknown tree forms, `perf=1` among other keys); the p95 over the last 10 s and invalid intervals; the readout line with and without measurements; the meter reporting one rung change, the old woods' share of every rung (smaller at each, never zero), never moving with auto off while still reading the frame time, and leaving an idle pause out; the meter feeding a perf recorder its frames and the rung change with its setting, and recording a step down and the step back up. The e2e in `playwright-tests/scene-3d.spec.js` ("the woods governor's frame readout").
