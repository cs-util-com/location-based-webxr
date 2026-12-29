# globe-haze.ts - the haze over the ground

- Purpose: the haze over the ground below the hand-over edge: the framework's
  sky-matched aerial perspective (`AtmosphereHaze`) on the tiles it is handed
  (the relief's, and the globe's own where an app asks for it), its strength following the ground sky's weight
  (`globe-ground-sky.ts`). Moved out of the globe lab
  (`labs/globe/globe-haze.js`) as a pure refactor; the framework module is
  imported by its bare subpath
  (`gps-plus-slam-app-framework/visualization/atmosphere/atmosphere-haze`),
  which the lab's import map points at the `/fw/` source and this package's
  `tsconfig.app.json` `paths` and vitest alias resolve to the same source.
- Public API:
  - `createGlobeHaze(scene, { visibilityKm, alongView?, groundLayer? })` sets `scene.fog` once (a
    `THREE.Fog` at `FOG_OUT_OF_REACH_M`, 1e12 m, and twice that) and
    returns `GlobeHaze`; RangeError as `AtmosphereHaze` for a visibility out
    of its range. `groundLayer` (none by default) compiles in a low haze over the ground beyond
    an edge (`AtmosphereHazeOptions.groundLayer`). `alongView` (off by default) compiles in the mean air
    density along the line of sight and the light scattered along it
    (`AtmosphereHazeOptions.alongView`),
    which an app's world view asks for through `globe-view-air.ts`:
    - `patch(tiles)`: patches every mesh `tiles` loads from now on (call
      it after every other `load-model` listener that changes the
      material: the relief's own lit material and the stencil writer).
    - `sync(atmosphere)`: copies the ground sky's sun, scale and sky view
      in (`AtmosphereHaze.sync`); call each frame from its first read on.
    - `setWeight(weight, scale)`: the haze's density scale, `weight x
scale` (0 above the edge); a no-op when unchanged; RangeError as the
      framework's for a negative or non-finite product.
    - `setGround({ up, heightM, radiusM })`: the round ground under the
      camera, each frame; no pixel takes more haze than the way to it
      (`AtmosphereHaze.setGround`). Its values are copied, so the caller may
      reuse the object. Never called, the mesh's own distance.
    - `state()`: `{ synced, density, patched }`.
    - `dispose()`: releases the framework haze and takes its own fog away
      (by identity: a fog the page set since stays).
  - `HazeTiles`: the `load-model` event source it patches (3d-tiles-
    renderer's `TilesRenderer`).
- Invariants & assumptions:
  - **One fog for the whole page.** `scene.fog` decides `USE_FOG` for
    every material in the scene; adding or removing it at the edge would
    recompile them all. Its planes sit out of reach, so three's stock fog
    (on the materials the haze does not patch) never starts, and the
    haze's own boundary fade is 0: the haze is the physical extinction
    alone.
  - **0 above the edge**: the density scale is the weight times the scale,
    so the look above the edge is exactly as before. While the density is 0,
    the haze switches to stock fog mode (whose planes sit out of reach at
    `FOG_OUT_OF_REACH_M`, so `smoothstep` is 0 and no pixel changes), skipping
    the per-fragment sky-view lookup and ray-sphere maths without recompiling
    any shader.
  - **Only the tile sets it is handed.** The globe's own tiles draw below the
    band as the stencil fill, where the relief left a pixel: all of them
    until the relief's view is in. An app with a hazed scene of its own there
    hands them too (`hazeFill`, `globe-view-air.ts`).
  - **The haze's own rule:** it is applied last, after the relief's hooks
    and the stencil writer; its patch chains the hooks before it and
    extends the program key.
  - Until the first `sync` the framework haze stays in three's stock-fog
    mode, which the out-of-reach planes make invisible.
- Examples:

  ```ts
  const haze = createGlobeHaze(scene, { visibilityKm: 60 });
  haze.patch(terrain.tiles); // after the stencil writer's listener
  // each frame
  if (firstReadDone) haze.sync(groundSky.atmosphere);
  haze.setWeight(weight, params.hazeScale);
  ```

- Tests: `globe-haze.test.ts` (the one fog out of reach; the density as
  weight times scale, only on a change; skipping the atmosphere haze branch
  when density is 0 and restoring it above 0; a refused strength keeps the
  last density and mode; the framework's RangeErrors; the
  patching of what loads after `patch`, counted once per material; the
  sync; the fog removed on dispose; the mean density along the view
  compiled in only when asked, seen in the patched program's key). In the browser,
  `labs/globe/globe-ground-sky.smoke.spec.mjs`: the renderer's program
  count is constant across the edge (the fog never flips), and the frame's
  continuity through the cross-fade with the haze on.
