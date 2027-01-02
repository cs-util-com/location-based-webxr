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

- `new ViewForests({ parent, frame, nearM, farM, setting, densityPerHa, crowns, detailM, requestFrame, treesArrived, treesChanged })`:
  - `renderer`: the library's renderer.
  - `drawer`: the `ForestDrawer` handed to `createForestLayer`. It marks the tree count stale on every change, and calls `treesArrived` for every tile that has trees: the view compiles their shaders before it draws the first. Every change, a rung's too, calls `treesChanged`: the shadow map must be drawn again.
  - `bindLayer(layer, enabled)`: the page's layer and the switch, for the AR pause and the perf log. It pauses the layer at once if AR is already on.
  - `setRung(setting)`: a rung the governor just moved to.
  - `setAr(inAr)`: AR entered or left. Only a change pauses or resumes the layer.
  - `setEye(camera)`: every frame, before the render. The camera's eye in the content root's space. It calls `requestFrame` while the renderer still has trees to sort for that eye: the view draws on demand, and after the camera stopped nothing else would draw the frame that finishes them.
  - `treesDrawn(camera, nowMs)`: the forest trees drawn (near crowns and stand-ins), and 0 while hidden.
  - `perfSection(camera, rung, setting, memory)`: the perf log's `forests` block (`forest-perf.ts`).
  - `dispose()`.
- `ViewForestLayer`, `ViewForestsOptions`.

## Invariants & assumptions

- **The tree count is cached.** It is recomputed when a tile arrives or leaves, when the forests are shown or hidden, when the rung or the frame changes, or after 500 ms (the eye moves the rings). Counting every tree every frame would cost the frames `?perf=1` measures.
- **The forests are tagged for the city shadows.** `userData[CITY_LAYER_KEY]` is `FORESTS_SHADOW_LAYER` (`city-shadows.ts`), because `applyShadowCasting` writes every mesh's flags under the content root by its layer. The forests receive in the city mode; their near trees cast through `osm-h3/three` `small-shadows`, not by these flags.
- **Both rings take the distance haze**, through the rig's `prepareFrame` (`AtmosphereHaze.applyToObject`): the near crowns' Lambert as any material, the stand-ins because their material asks (`userData.atmosphereHaze`, `forest-renderer.ts.md`). Nothing here applies it; the test pins that the two packages agree on the flag, since neither imports the other's. In AR the haze is on three's plain fog in every material at once, through the one shared uniform.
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
  requestFrame: () => this.requestFrame(),
  treesArrived: () => this.firstDraw.arrived("forests"),
  treesChanged: () => this.cityShadows.smallCastersChanged(),
});
forests.bindLayer(layer, () => selectForests(store.getState()));
// each frame, before the render:
forests.setEye(camera);
```

## Tests

`view-forests.test.ts`:

- the forests tagged with their shadow layer;
- the trees drawn counted at once after a tile arrives or leaves;
- a tile with trees announced, one without not;
- no trees counted while the forests are hidden;
- the layer paused in AR and resumed after;
- the eye handed to the renderer in the content's own space;
- another frame asked for while the renderer still sorts, and none once it is done;
- the perf block built from the renderer, the layer and the switch, and reporting the renderer's capped close ring across rungs;
- the haze on the near crowns and the stand-ins alike, the stand-ins with and without the far shadow under two keys, and AR's plain fog behind the same shared uniform. `playwright-tests/looks-programs.spec.js` compiles and draws the stand-ins' hazed programs on a GPU.
