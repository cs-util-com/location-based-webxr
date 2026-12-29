# globe-air.ts - the air's per-frame wiring

- Purpose: what the globe's three air drawers (the space pass over the
  Earth, the framework's ground sky, the haze over the relief) are told
  each frame and in which order, moved out of the globe lab as a pure
  refactor. The drawers themselves (`globe-atmosphere.ts`,
  `globe-ground-sky.ts`, `globe-haze.ts`, also moved out of the lab) are
  passed in, so the wiring is tested over recording fakes rather than
  WebGL.
- Public API:
  - `createGlobeAir({ ellipsoidRadii, groundRadiusKm, sun, globeGroup,
spacePass, groundSky, haze })` returns `GlobeAir`:
    - `step(params, { cameraEcef, framed })`, once a frame after the clip
      planes: the observer's height over the ellipsoid's image
      (`observerAltitudeKm`, km), the sun turned into the world by the
      globe group's matrix, then either the ground sky's `update` (when
      `groundSky` is 1 and `sky` is not 0; its width never wider than the
      edge) or the space view's values (`{ weight: 0, exposure:
sunIntensity }`); then the haze's `sync` from the ground sky's first
      `read` stage on, and the haze's `setWeight(weight,
hazeScale)`. RangeError for a camera that is not finite.
    - `finish(params)`, after the cloud volumes' updates: the sun's
      intensity becomes the eased exposure times the ground sky's
      `sunOnGround` scale, its colour that sun's (the space pass keeps the
      exposure: it carries the air itself); the shell's thickness is
      `shellThicknessAt(max(0, observerKm), atmoThickness)` with
      `atmoRamp` 1, `atmoThickness` otherwise, set on the space pass only
      when it changed.
    - `render(camera, params, { drawn, worldFromEcef, sunEcef, sceneDepth
})`: the space pass, its sky share `1 - weight`, its ground share 1
      (or `(1 - weight) * hazeScale` with `atmoGround` 0), its scene depth weighted by
      the weight; nothing when `drawn` is false.
    - `setLook(params)`, whenever a page setting changes: the space
      pass's live `steps` and `strength` (`atmoSteps`, `atmoStrength`),
      never its thickness, which is `finish`'s alone.
    - `observerKm()`, `weight()`, `groundSkyState()` (the ground sky's
      `state()` plus `observerAltitudeKm`) for the lab's other passes and
      its `state()` adapter.
  - `params` carries the lab's hash names: `groundSky`, `sky`,
    `skyEdgeKm`, `skyWidthKm`, `skyStepPct`, `sunIntensity`, `hazeScale`,
    `atmoRamp`, `atmoThickness`, `atmoGround`, `atmoSteps`, `atmoStrength`,
    and `lowSunCalm` (1 in an app's view, absent in the lab: a calmer camera
    from the air at a low sun, `globe-sun-air.ts`, and the rim's own colour,
    `globe-rim.ts`);
    the lab passes its `params`.
- Invariants & assumptions:
  - The lab's order is kept: `step` between the clip planes and the cloud
    volumes' updates, `finish` after them (the volumes update with the
    frame's previous sun intensity, as before the move), `render` after
    the cloud volumes' draws.
  - Before the first `step` the weight is 0, the exposure NaN and the
    observer at +Infinity, as the lab's initial values.
    A `finish` before any `step` (the lab never calls it so; another
    caller of this factory might) throws an Error and touches neither the
    sun nor the shell: a silent fallback would hide the misordering, and
    the NaN exposure would draw the scene black.
  - **The haze follows the ground sky every frame from its first `read`
    stage on.** Before that read the sky's tables are empty. After it the sky
    draws with its new observer at once, while its next `read` comes frames
    later: synced at the reads only, a camera that jumped outward kept the
    thick air of its low place for those frames.
  - The shell's look is a shader setting: it is set only when the
    thickness changes, and nothing else sets it: the live look
    (`setLook`) leaves it out. Before that, the lab's live controls set
    the far thickness on the space pass directly, which the cache here
    never saw, so below the ramp any setting change left the shell at the
    far thickness until the ramp next moved.
- Examples:

  ```ts
  const air = createGlobeAir({
    ellipsoidRadii: [radii.x, radii.y, radii.z],
    groundRadiusKm: EARTH_ATMOSPHERE.groundRadiusKm,
    sun: globe.sun,
    globeGroup: globe.group,
    spacePass: atmosphere,
    groundSky,
    haze,
  });
  air.step(params, { cameraEcef, framed: frameTarget() !== null });
  // ... the cloud volumes ...
  air.finish(params);
  ```

- Tests: `globe-air.test.ts` (the ground sky's inputs and the narrowed
  width; the ground sky left alone when off; the haze's sync every
  frame from the first read on and its weight; the sun's intensity set in `finish`, a `finish` before any
  `step` refused; the shell's
  thickness by the ramp, only on change, the ground's below the ellipsoid;
  the live look leaving the thickness to the ramp; the space pass's
  shares; the state; a non-finite camera refused).
