# globe-view-air.ts - the air for an app's globe view

- Purpose: the lab's three air drawers (the space pass over the Earth,
  `globe-atmosphere.ts`; the framework's ground sky, `globe-ground-sky.ts`;
  the haze over the relief, `globe-haze.ts`) made for a `GlobeView` and
  wired through `globe-air.ts`, so an app gets the blue sky below the
  hand-over edge with one call. The view core (`globe-view.ts`) draws only
  the sun's disc, the stars and navy space: without the air the sky is
  black at noon. Reached through the package's `./view` export.
- Public API:
  - `mountGlobeViewAir(view, { coarsePointer, drawers?, clouds?, hazeAlongView?, hazeGroundLayer? })`
    returns `GlobeViewAir`. `clouds` is a `CloudsFactory`
    (`globeViewClouds(view)`, `globe-view-clouds.ts`): made with the
    drawers, then stepped, drawn and patched in the lab's order;
    absent, no heavy clouds. `view` is a `GlobeView` (structurally: its renderer,
    scene, camera, globe, `ecefCamera()`, `frameTarget()`); `drawers` is
    a test seam (default: the real three, made for the view's renderer
    and scene; the haze sets `scene.fog` once), called with the view and
    `{ hazeAlongView }`. `hazeGroundLayer` gives the haze a low
    layer around a city (`createGlobeHaze`'s `groundLayer`). `hazeAlongView` (off by default) builds the haze
    with the mean air density and the light along the line of sight
    (`createGlobeHaze`'s `alongView`) and the ground sky with its clamp at
    the true horizon (`createGlobeGroundSky`'s `trueHorizon`), so the far
    land and the sky meet in one colour; the editor's globe leaves it off.
    - `afterSky()`: call from the view's `afterSky` seam. The ground sky
      over the space sky, before the Earth (nothing above the edge).
    - `step({ shareClouds?, visibilityKm?, hazeShare? })` (`hazeShare`, 1 by default, scales the haze and the space pass over the ground): once a frame after the camera is placed
      (the editor calls it from its `update` seam). The hand-over at the
      camera's height (`framed` while the view has a frame target), then
      the clouds' step (they read the observer's height and ask
      `shareClouds(flat)` for the cloud shell's share; without clouds it
      is asked at a flat share of 1, and the air sets the shell's height
      to the clouds' `cloudShellKm` (3 km) itself, since the shell is made
      at height 0, under the terrain, and only the heavy clouds set it), then the globe's sun at the eased
      exposure and the shell's thickness. `visibilityKm` is the visibility
      of the air under the hand-over's edge, for an app that knows the
      place's: the ground sky takes it before its step, and the haze follows
      the sky. The same value again does nothing; a new one rebuilds the
      sky's tables once. Left out, the sky keeps the last
      one given (60 km before the first). RangeError unless positive and
      finite, also without a ground sky. The space
      pass and the light on the cloud shell keep 60 km: they stand for the
      whole Earth, and the space pass is gone under the edge.
      `skyGlow` (`{ colour, riseDeg }`) adds an app's own light to the ground
      sky, whole at the horizon: a town's in the night sky. The sky's own
      colour, the haze and the baked light stay as they are.
    - `afterScene()`: call from the view's `afterScene` seam. The space
      pass over the Earth and the sky, after the clouds' drawing.
    - `haze(tiles)`: the clouds' shadow patch first, then hazes every model
      `tiles` loads from now on; call it for each relief the app draws,
      before it loads and after the relief's own load hooks.
    - `hazeFill(tiles)`: the haze alone, for the globe's own tiles, where an
      app draws a hazed scene of its own on the globe. They are the ground
      until the relief's whole view is in, and stay it where a tile of it
      fails; without it the hazed scene stands in them as a dark square.
      Call it after the stencil fill's listener (`mountGlobeRelief`).
    - `hazeObject(object)`: the haze on one object that is there already, such as
      a city's water, which mirrors the haze's sky.
    - `setClouds(on)`: the heavy clouds' switch (nothing without them).
    - `cloudShell()`: the clouds' `shell()`, or null without the clouds.
    - `state()`: `{ weight, observerKm, groundSky, clouds }` (`clouds`:
      the clouds' `state()`, or null) (the ground sky's
      `state()`: `supported`, `lastStage`, `rebuilds`, its exposure).
    - `hazeSource()`: the ground sky's tables, sun and visibility, all that
      the globe's haze reads, for a scene drawn into the same frame that
      needs the same haze; null only while no
      ground sky is mounted. At weight 0 the sky is not drawn and its
      values are still returned: ask `state().weight` for that.
    - `redrawTables()`: asks the space pass, the ground sky and the clouds (and no
      other sky on the canvas) to draw their one-shot tables again, as
      after a context restore, for a caller whose compile-only frames took
      their draw.
    - `dispose()`: frees the clouds and the three drawers (one that throws leaves the
      others to run); idempotent; every part then does nothing.
- Invariants & assumptions:
  - The lab's settings (`globe-lab.js`'s defaults): the hand-over's edge,
    width and step from `GLOBE_SKY_HAND_OVER`, the space pass's thickness
    and strength from `GLOBE_ATMOSPHERE`, its samples by the pointer
    (`defaultAtmosphereSteps`), the haze's scale 1, the shell's ramp on,
    the space view's exposure the globe sun's intensity at the mount.
  - The ground's veil fades with the sky below the edge (`atmoGround` 0):
    the space pass fades out entirely there and the haze carries the
    ground. The lab's `atmoGround=1` keeps it, its rays ending at the
    drawn relief's depth; the view does not, since a veil kept below the
    edge is a full-canvas march (about 0.65 s of a 1 s frame in a software
    renderer).
  - **The low sun.** The view's sun stays white all the way down; the ground's
    shader takes the air off it (`uSunAir`, set to 1 here), each pixel by its
    own sun, so slopes that face a low sun are not burnt white. From 1.5 to
    8 km up a low sun also gets the calmer camera, and the Earth's rim keeps
    its colour (`lowSunCalm`). From a 20 degree sun up none of it counts.
  - **Known price of the fade:** the haze's strength follows the
    observer's height, so at 40 km it is nearly nothing and cannot replace
    the veil. A descent turns blue to olive and loses almost half its
    brightness between 80 and 40 km (mean colour of the picture's lower
    part 44,62,84 hue 213 at 71 km; 33,36,27 hue 86 at 43 km), then goes
    blue again near 15 km as the haze returns. With the veil kept it read
    47,66,91 and 50,71,97, hue 213-216 from 217 km down to 7 km (measured
    2026-11-06, editor, noon, tilt 55).
  - Nothing is drawn before the first `step` (there is no hand-over yet;
    `globe-air.ts` refuses `finish` before it) and nothing after
    `dispose`.
  - **The haze ends at the ellipsoid**: each `step` hands the haze the
    ground under the camera (`GlobeHaze.setGround`), reusing one ground object
    to avoid per-frame allocations. The globe's first tiles
    are so coarse that they lie tens of km under the ground they stand for,
    and by their own distance they showed as thick blue air. The ground sphere
    uses the mean radius `(radius.x + radius.z) / 2` rather than the radius at
    the camera's latitude; this is tens of metres off for a point 300 km away, negligible
    against the haze's visibility scale.
  - The globe's sun intensity is written every `step` (the eased
    exposure): an app must not set it itself while the air is mounted.
- Examples:

  ```ts
  let air: GlobeViewAir | null = null;
  const view = createGlobeView({
    // ...
    seams: {
      update: () => air?.step(),
      afterSky: () => air?.afterSky(),
      afterScene: () => air?.afterScene(),
    },
  });
  air = mountGlobeViewAir(view, { coarsePointer: false });
  air.haze(relief.tiles);
  ```

- Tests: `globe-view-air.test.ts` over recording fakes (the ground sky
  drawn with the view's camera; the hand-over's edges, the framed flag and
  the eased sun; the space pass's shares at full and no weight, no scene
  depth; the look by pointer; the haze's tiles and sync, the globe's own tiles
  hazed alone, the ground under the camera each frame; dispose once and
  nothing after; nothing before the first step; the redraw request reaching
  both of its skies; the real ground sky's clamp with and without the haze
  along the view; the clouds stepped,
  drawn and patched in the lab's order, their switch and state; the
  flat share of 1 without clouds; the frame's visibility given to the ground
  sky before its step, and the haze source, null without a ground sky). The drawing itself is
  checked in a browser by the Tour Viewer's `editor3d-globe.spec.js` (the
  sky's colour at noon and at midnight) and the lab's own smokes.

- The sea: each step hands `groundSky.atmosphere`'s tables to `view.sea`
  (null while the ground sky has none, which keeps the flat glint).
