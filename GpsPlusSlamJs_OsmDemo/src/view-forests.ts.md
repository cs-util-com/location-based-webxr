# `view-forests.ts`

## Purpose

The forests as the 3D view holds them:

- the library's forest renderer (`osm-h3/three` `createForestRenderer`) under the content root;
- the drawer that the page's forest layer drives;
- the eye, fed each frame;
- the AR pause;
- the numbers that the `?perf=1` readout and log report.

It is a file of its own because `BuildingView` builds a `WebGLRenderer` and cannot be built in a unit test. This part needs no GPU.

## Public API

- `new ViewForests({ parent, frame, nearM, farM, setting, densityPerHa, crowns, detailM })`:
  - `renderer`: the library's renderer.
  - `drawer`: the `ForestDrawer` handed to `createForestLayer`. It marks the tree count stale on every change.
  - `bindLayer(layer, enabled)`: the page's layer and the switch, for the AR pause and the perf log. It pauses the layer at once if AR is already on.
  - `setRung(setting)`: a rung the governor just moved to.
  - `setAr(inAr)`: AR entered or left. Only a change pauses or resumes the layer.
  - `setEye(camera)`: every frame, before the render. The camera's eye in the content root's space.
  - `treesDrawn(camera, nowMs)`: the forest trees drawn (near crowns and stand-ins), and 0 while hidden.
  - `perfSection(camera, rung, setting, memory)`: the perf log's `forests` block (`forest-perf.ts`).
  - `dispose()`.
- `ViewForestLayer`, `ViewForestsOptions`.

## Invariants & assumptions

- **The tree count is cached.** It is recomputed when a tile arrives or leaves, when the forests are shown or hidden, when the rung or the frame changes, or after 500 ms (the eye moves the rings). Counting every tree every frame would cost the frames `?perf=1` measures.
- **The forests are tagged for the city shadows.** `userData[CITY_LAYER_KEY]` is `FORESTS_SHADOW_LAYER` (`city-shadows.ts`), because `applyShadowCasting` writes every mesh's flags under the content root by its layer. The forests receive in the city mode and cast no shadow.
- **AR pauses the layer** through `setAr`, which the view's shell material hold calls after every rebuild (`building-view.ts`). AR also shows `data-forests` as `off`.

## Examples

```ts
const forests = new ViewForests({
  parent: contentRoot,
  frame,
  nearM: knobs.forestNearM,
  farM: knobs.forestFarM,
  setting: meter.setting(),
  densityPerHa,
  crowns: knobs.forestCrowns,
  detailM: knobs.forestDetailM,
});
forests.bindLayer(layer, () => selectForests(store.getState()));
// each frame, before the render:
forests.setEye(camera);
```

## Tests

`view-forests.test.ts`:

- the forests tagged with their shadow layer;
- the trees drawn counted at once after a tile arrives or leaves;
- no trees counted while the forests are hidden;
- the layer paused in AR and resumed after;
- the eye handed to the renderer in the content's own space;
- the perf block built from the renderer, the layer and the switch.
