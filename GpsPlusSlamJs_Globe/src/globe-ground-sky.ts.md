# globe-ground-sky.ts

## Purpose

The ground sky in the globe lab: the framework's physical sky (`SkyAtmosphere`) seen from the camera's
height, taking over the sky's pixels below the hand-over edge, faded in by
the cross-fade's weight, with the exposure eased from the space view's to
the ground sky's. Moved out of the globe lab as a pure refactor; the
framework sky is imported by its bare subpath
(`gps-plus-slam-app-framework/visualization/atmosphere/sky-atmosphere`),
which the lab's import map resolves to the `/fw/` source.

## Public API

- `createGlobeGroundSky(renderer, { trueHorizon? })` (`trueHorizon`, off by
  default, is the framework sky's option: the sky below the horizon repeats
  the sky just above the true horizon, not above level) returns (the sky in the framework's units,
  a sun intensity of 1, so its scene scale is its exposure):
  - `supported`: false where the framework sky cannot run (no float
    targets); the lab then keeps the space sky all the way down.
  - `atmosphere`: the `SkyAtmosphere` (null where unsupported).
  - `update({ altitudeKm, sunWorld, framed, edgeKm, widthKm, stepPct,
spaceExposure })`
    → `{ weight, exposure }`, once a frame before drawing. `altitudeKm` is
    the observer's height over the ellipsoid's image
    (`observerAltitudeKm` in `globe-atmosphere-frame.ts`), `sunWorld` the
    sun's unit direction in the world, `framed` whether the world is the
    target's local frame. `weight` is the ground sky's share of the sky,
    `exposure` the sun's eased scale in the scene, which IS the globe's sun
    intensity (`spaceExposure`, the lab's sun intensity, above the edge).
  - `render(camera)`: draws the ground sky into its own target and
    composites it over the frame with the weight; nothing at weight 0.
    After the space sky, before the Earth.
  - `sunOnGround()` → `{ scale, colour }`: the sun through the whole air
    down to the ground, whatever the camera's height, relative to the
    exposure, eased in by the weight. `scale` is 1 and `colour` white above
    the edge and without a sky. The air multiplies it into the globe's
    light; the sky and the veil carry the air themselves.
  - `state()`: `{ supported, weight, exposure, automaticExposure,
observerKm, rebuildPending, lastStage, rebuilds }`, `rebuilds` counting each stage done.
  - `dispose()`.

## Invariants & assumptions

- **Its own scene, without an environment**: the sky, the cloud sheet and
  the cloud slab are shader materials that read no `scene.environment`, so the
  sky bakes none (`environment: false`) and `rebuilds.bake` stays 0. A lit
  material added to this scene would get no sky light.
- **Staged rebuilds**: `rebuild: 'staged'`, one stage a frame
  (`stepRebuild`); the observer in log steps of `stepPct` and the sun in
  0.25 degree steps (`globe-sky-hand-over.ts`), so a descent costs about
  one rebuild per step and no frame carries a whole one.
- **It works a width above the edge** (`altitudeKm < edgeKm + widthKm`), so
  its tables are built before its weight leaves 0.
- **The composite** (a full-screen triangle over a half-float sky target, both from `globe-full-screen.ts`) does the tone mapping and the output colour space
  (three applies neither when drawing into a target): the result is the
  sky drawn straight to the canvas, faded. The space sky's stars and sun
  disc fade under it while its own disc fades in, so the two discs are
  never both at full.
- **The camera adapts by 0.5** (`exposureAdaptation`), not the framework's
  street default of 0.75. Swept over 0.3, 0.4, 0.5, 0.6 and 0.75, suns 15, 8,
  3, 1, -1, -3 and -6 degrees, at 40, 9 and 0.3 km: from 3 degrees up the
  values differ by less than the eye tells, so the value is decided at dusk.
  At -3 degrees 0.3 leaves the frame nearly black and 0.75 washes the sky
  white and burns the pale roofs; 0.6 starts to, 0.4 starts to go dark. The
  value is a look. Only with the ground look (`groundLook`, the lab's
  `atmoGround` knob): without it the framework's camera and a white sun
  stay, the camera calmed towards 0.5 by the frame's `calmShare` (0 when left
  out; a low sun seen from the air).
- **One eased exposure**: `easedExposure(spaceExposure, automatic, weight)`,
  in ONE unit, the sun's scale in the scene: the
  ground sky (sun intensity 1) gets it through its exposure compensation,
  and it is the globe's sun intensity. The framework's automatic exposure
  is calibrated as pi at its reference light for a sun intensity of 1, so
  the ends are comparable: 5 in space, about 4.2 at 60 km over the Alps at
  noon. The first build multiplied the globe's 5 by the automatic 4.2 as
  well, counting the scale twice (2 EV brighter, 2026-10-05). The space
  view's value above the edge, so the space view
  is unchanged there.
- **Only in the local frame**: before a target the world is ECEF, "up"
  means nothing to a flat sky, and the weight is 0.

## Examples

```js
const groundSky = createGlobeGroundSky(renderer);
// each frame
const { weight, exposure } = groundSky.update({
  altitudeKm,
  sunWorld,
  framed: worldFrame.target !== null,
  edgeKm: 80,
  widthKm: 40,
  stepPct: 5,
  spaceExposure: 5,
});
globe.sun.intensity = exposure;
sky.render(renderer, camera);
groundSky.render(camera);
renderer.render(scene, camera);
```

## Tests

`globe-ground-sky.test.ts` (under Node with a recording fake renderer:
the space view's values where unsupported, unframed or above the edge's
reach; the weight, the eased exposure and one counted rebuild stage below
the edge; the draw into its target with the cloud slab hidden, then the
composite, and nothing at weight 0; no environment baked, and only shader
materials in the scene in every cloud mode). The arithmetic is unit-tested in
`globe-sky-hand-over.test.ts` and the staged rebuild in the framework's
`sky-atmosphere.test.ts`. The look is exercised by the lab's
`globe-ground-sky.smoke.spec.mjs` (the hand-over's continuity, the
exposure's steps, the rebuild count).
