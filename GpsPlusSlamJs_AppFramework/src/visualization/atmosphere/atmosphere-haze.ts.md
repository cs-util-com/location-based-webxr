# atmosphere-haze.ts

## Purpose

Sky-matched aerial perspective for three.js's own materials: distant geometry
fades toward the sky's colour in its own view direction, with the air's
per-channel extinction, replacing the one-colour fog. An `onBeforeCompile` patch
of three's fog chunks.

## Public API

- `AtmosphereHaze`: `new AtmosphereHaze({ visibilityKm, observerAltitudeKm?, densityScale?, alongView?, groundLayer? })`
  - `alongView` (off by default): compile in the mean air density along the
    line of sight, and the light scattered along it, in place of the density
    and the sky's colour at the camera's height (see "The mean density along
    the view" and "The light along the view" below). Without it the shader text,
    the uniforms and the program key are exactly those of a haze without
    the option (a snapshot pins them).
  - `groundLayer` (none by default): a `HazeGroundLayer` (`name`, `glsl`,
    `uniforms`), such as the ground fog (`ground-fog.ts`), under a program key of
    its own. Its `atmGroundLayer(surface, eye, dir, way)` gives the surface with
    the layer over it, and the haze goes over both. GLSL that is wrong fails when
    the material compiles.
  - `setAlongView(on)`: with the option, switches it per frame through the
    uniform `atmHazeAlongView` (1 at first), so one program serves both;
    throws `Error` on a haze built without it.
  - `apply(material)` — patch one material; idempotent while the patch is
    intact, re-patches if the hook was replaced (see below);
    THROWS if another `AtmosphereHaze` already patched it (two hazes would
    stack two fades and fight over one cache key). Chains an existing
    `onBeforeCompile` (bound, runs first) and extends the program cache key
    with the previous patch's identity (`|atmosphere-haze` suffix), through
    the shared `chainShaderPatch` (`../../utils/chain-shader-patch.ts`); on
    a heal its own old key is passed as the stale key, so it is not kept.
  - `applyToObject(root)` → how many materials were newly patched or healed (skips
    `fog: false`, `toneMapped: false` materials, which draw in display
    space where a scene-linear haze would be wrong, and `ShaderMaterial`s
    that do not ask for it).
    - **A `ShaderMaterial` asks with `userData.atmosphereHaze = true`.** It
      promises that its shaders include `fog_pars_vertex`, `fog_vertex`,
      `fog_pars_fragment`, `tonemapping_fragment` and `fog_fragment`, that
      a view-space `mvPosition` is in scope at `fog_vertex`, and that
      `gl_FragColor` is scene-linear at `tonemapping_fragment`. Any other
      keeps what it does: it may fog itself, and a missing chunk throws
      `HazeAnchorError` at its first compile.
  - **A material that mirrors the sky** sets `userData.atmosphereHazeSky = true`
    before the haze is applied. Its fragment then has the macro
    `ATM_HAZE_DRAWN_SKY` and `vec3 atmHazeDrawnSky(vec3 dir)`: the sky as it is
    drawn, with the balance and the veil, without clouds and the sun's disc. It
    reads the haze's uniforms, so it follows whoever lends the haze another sky
    for a frame. Only while `atmHazeMode > 0.5`: in `'fog'` mode the table is
    empty. Other materials keep their shader text.
    Such a material can name painted water in itself with the macro
    `ATM_HAZE_WATER`, an expression from 0 to 1: the haze then lays that sky over
    it, half of it seen flat and 2 % from above, as far waves mirror it.
  - `sync({ sharedUniforms, visibilityKm })` — copy the current atmosphere's
    state (sun, scale, sky-view LUT, visibility; with `alongView` also the
    transmittance and the multi-scattering LUT) in, and derive the
    observer altitude from its `atmObserverRadius` (validated). Call after
    the atmosphere changes or is replaced.
  - `setMode('atmosphere' | 'fog')` — `'fog'` = three's stock fog with a
    neutral 1×1 texture bound (AR, or no atmosphere yet).
  - `mode` — the requested mode (so an AR session can restore it).
  - `setDensityScale(k)` — multiplier on the physical extinction (≥ 0).
  - `setVeil(rgb | null, strength = 1, riseDeg = 0)`, `veil` and `veilStrength`: a fixed
    scene-linear colour the haze fades toward in place of the sky-view LUT
    colour (an app's look control); `null` (the default) is the sky's
    colour, and zeroes the colour uniform. Each channel must be finite and
    ≥ 0, the strength in [0, 1] (`RangeError`). The colour is
    premultiplied by the strength, as `SkyAtmosphere.setHorizonVeil`'s:
    the haze keeps `1 - strength` of the balanced sky and adds the colour.
    With a rise the veil falls off above the horizon with the weight of
    `horizon-veil.ts`, as the visible sky's does; 0 keeps it at every height.
    Survives `sync`.
  - `setSkyBalance(rgb | null)` and `skyBalance`: the gain the visible sky
    takes (`SkyAtmosphere.setSkyBalance`), applied to the sky colour the
    haze fades toward, so the distance meets the balanced sky without a
    seam; a set veil replaces the balanced sky. `null` (the default) is
    (1, 1, 1). Same validation; survives `sync`.
  - `setRim(centre | null, innerM = 0, outerM = 0, strength = 1)` and `rim`
    (with its `strength`): the strength in [0, 1] weights the rim's fade,
    inside the shader's `atmHazeRimOn > 0.0` branch (its NaN guard), so a
    rim that follows a veil's strength fades in with it. A radial
    boundary fade around a horizontal centre (world x, z), complete at
    `outerM`, for an app whose ground is a finite tile: its rim then fades
    into the haze colour instead of standing against the void. `null` (the
    default) switches it off. The centre must be finite and
    `0 <= innerM < outerM` finite (`RangeError`, nothing changed). The fade
    is the larger of the depth fade and the rim fade, so it only adds haze.
  - `setGround({ up, heightM, radiusM } | null)`: the round ground under the
    camera (up in world axes, metres). No pixel then takes more haze than the
    way to it: a globe's first, coarse tiles lie tens of km under the ground
    they stand for, and by their own distance they would show as thick blue
    air. `null` (the default) and a height of 0 or less take it off. Finite,
    with a radius above 0 (`RangeError`, nothing changed). Survives `sync`.
  - `uniforms` (the haze's own shared objects), `dispose()`.
- `HazeAnchorError` — thrown at compile time when three's shader lacks an
  anchor the patch hooks.
- Pure twins of the GLSL: `hazeExtinctionPerMetre(visibilityKm,
observerAltitudeKm)`, `hazeTransmittance(distanceM, extinctionPerM)`,
  `hazeBoundaryFade(depth, near, far)`,
  `hazeGroundDistance(down, heightM, radiusM)` (Infinity past the horizon).
- Twins of the option's GLSL: `HAZE_LEVEL_KM` (0.001, the level band),
  `hazeMeanDensity(fromKm, toKm, scaleHeightKm)` (`atmHazeMeanExp`),
  `hazeMeanOzone(fromKm, toKm)` (`atmHazeMeanOzone`),
  `hazeMeanExtinction(fromKm, toKm, mieExtinctionPerKm)`
  (`atmHazeMeanExtinction`, per km and channel; the medium itself for a
  level way),
  `hazeAlongViewStartKm(groundHeightM, observerAltitudeKm)` (`atmH0`, the
  height the mean starts at) and
  `hazeRiseM(up, distanceM, heightM, radiusM)` (`atmHazeRise`: the height a
  ray gains over a round ground; any one unit for all four) and
  `hazeAlongViewLight(ray, air)` (`atmHazeLight`: the colour of the haze
  along the way, in 4 pieces; `HazeLightRay` holds the
  line of sight, `HazeLightAir` the air and the two tables as functions).

## Invariants & assumptions

- The haze runs BEFORE `<tonemapping_fragment>`, in scene-linear light. three
  applies its own fog after tone mapping and the output conversion (display
  space); in `'atmosphere'` mode that stock fog is skipped.
- `keep = exp(−σ·d) · (1 − boundary)`: physical extinction times three's
  linear-fog ramp from `fog.near` to `fog.far`. `scene.fog` must be a
  `THREE.Fog` (or `FogExp2`): it enables the chunks and still carries
  near/far, so the fade completes at the far plane.
- The in-scatter colour (without `alongView`) is the sky-view LUT in the view direction, clamped just
  above the horizon (below it the LUT holds the ground) by
  `atmHorizonClampedDir`, the SAME clamp the visible sky uses, so a hazed ridge
  meets the sky above it without a seam. The clamp height
  (`EARTH_ATMOSPHERE.horizonClampDirY`, 0.02) was swept: noon and hazy stay
  within ±15 % of the unclamped horizon; golden-hour anti-sun moves −18 %…+42 %;
  a taste knob, not yet tuned.
- THE HAZE OWNS ITS UNIFORMS. Patched materials capture them for good; an
  atmosphere that is disposed and rebuilt needs only `sync`. (The first
  version borrowed the atmosphere's objects, which a rebuild would have left
  stale in every material.)
- Mode `'atmosphere'` takes effect only after a `sync` supplied a LUT.
- SELF-HEALING, because a later plain assignment of `onBeforeCompile` drops the
  patch (three has one hook slot, so no API can prevent it; the rule that an
  installer run after the haze must not remove it is met this way instead). The
  haze records the hook and key it installed; `apply` and `applyToObject`
  re-patch a material whose hook was replaced, chaining the new hook first and
  keying the program by the NEW hook's source (the haze's old key would
  otherwise make three reuse the stale program). An app whose installers assign
  late re-applies before each render; an unchanged material costs one
  comparison.

- THE VEIL IS A MIX, OFF BY DEFAULT. The shader computes the sky colour as
  always, then
  `atmHazeSky = atmHazeSky * atmHazeSkyBalance * (1 - atmHazeVeilOn * w) + atmHazeVeil * w`,
  `w` 1 without a rise, else the horizon veil's weight in the view direction
  (the sky balance `atmHazeSkyBalance` is (1, 1, 1) by default; the veil's
  colour is premultiplied by its strength, so code that writes the uniforms
  itself clears both); with `atmHazeVeilOn` 0 and a black veil the sky colour passes unchanged, so an app that
  never calls `setVeil` renders exactly what it did. The veil is constant
  across azimuths (the sky's colour varies with the sun's); above the horizon
  it follows the sky's own fall-off when the app names a rise, so a fully
  hazed tower is the sky behind it and not a white shape before a darker sky,
  and it is scene-linear: an app that states it as a screen colour inverts
  its own tone mapping first. Fog mode ignores it.
- THE RIM IS OFF BY DEFAULT and only ever raises the boundary fade
  (`max`), on the world position's horizontal distance from the centre;
  with `atmHazeRimOn` 0 the shader's result is unchanged. The rim term is
  branched on `atmHazeRimOn`, never weighted by it: GLSL ES leaves
  `smoothstep` undefined for edges that do not rise, and a NaN would pass a
  weight of 0. The uniform's default edges (0, 1) rise anyway.
- THE GROUND IS OFF BY DEFAULT and only ever shortens the way (`min`), so
  what stands above it keeps its own distance. The root is written as a
  quotient (`c / (b + sqrt(b² - c))`): as a difference of two Earth radii it
  has no digits left in 32 bits.

- THE MEAN DENSITY ALONG THE VIEW IS AN OPTION, OFF BY DEFAULT. The
  extinction `atmHazeExtinction` is the air's at the camera's height (the
  synced observer). Seen from high up, that thin air holds for the whole
  way down to the ground, so the land takes too little haze and the haze
  turned from blue to green at about 10 km above a city. With `alongView`
  the extinction is the mean of the medium between the camera's height
  `h0` and the height of the point the way ends at, `h1`:
  `σ = atmHazeAlongScale · mean(h0, h1)`, where the uniform
  `atmHazeAlongScale` is the density scale (code that writes the uniforms
  itself writes it beside `atmHazeExtinction`). `h0` is the ground's
  height (`atmHazeGround.w`, the camera's true height) when a ground is set,
  else the synced observer's (`atmObserverRadius`): the sky's observer is
  rounded in steps, and a way cut at the true ground but started at the
  rounded height ended above or below the land, its haze jumping with each
  step. `atmHazeExtinction`, built at the rounded height, is not read
  then. Rayleigh and Mie
  are exponential layers, so their mean is the closed form
  `H (e^(-a/H) - e^(-b/H)) / (b - a)`; the ozone tent's mean is the
  difference of its area. Within `HAZE_LEVEL_KM` (1 m) of each other the
  two heights count as one and the mean is the density at `h0`: no divide
  by a rise of zero, and a level way takes the air at `h0`. `h1` is found
  from the way and the view's angle to the ground's up (`atmHazeGround.xyz`,
  the world's y until `setGround`) over `atmHazeGroundRadius`, the rise
  written as a quotient (`hazeRiseM`), and clamped at 0 km. The Mie share
  uses `atmMieExtinction`, the synced sky's.
- THE MEAN IS NOT EXACT NEAR THE HORIZON. The height is taken as running
  evenly along the way; over the round earth a long way sags into thicker
  air, so the haze comes out too thin there, never too thick. Against a sum
  along the true ray (visibility 9, 45 and 60 km, cameras from 0.3 to 45 km
  up) the share of haze is off by at most 2 points of 100 for ways up to
  100 km. Within a fifth of the horizon's angle below the horizon it is off
  by up to 5 points from 10 km up, 9 from 20 km and 16 from 45 km (red, 60 km of
  visibility, ways of 200 to 700 km, where green already stands above 85).
- THE LIGHT ALONG THE VIEW COMES WITH THE SAME OPTION. The sky-view LUT holds
  the sky seen from the camera's height. From km up that sky is thin blue air
  while the way to the ground ends in the dense low air, so the share of haze
  was right and its colour was not: at 25 km of way, 20 km of visibility and
  20 degrees down its blue was 3.6 times its red where a full sum has 1.8, and
  the land turned as blue as water. With `alongView` the colour is the light
  the air on the way scatters toward the camera over the share it hides:
  - four pieces, the borders at `1 - (1 - k/4)^1.5` of the way (finer toward
    the far end, which lies in the thick air), each with the mean density
    between its two heights and the light at its middle: the sun through the
    air above (transmittance LUT) times the phases, and the light scattered
    more than once (multi-scattering LUT). Eight table reads per pixel.
  - the colour does not go dark where there is no haze (a density scale of 0, a
    way of no length): the far fade and the rim still turn the ground into it.
    It then is the colour of a density scale of 0.001, and each piece hides at
    least a millionth. The share of haze itself is not touched.
  - the sky balance and the veil lie over it as over the sky's colour.
  - the sky-view LUT is read only while the option is switched off
    (`setAlongView(false)`): a pixel pays for one of the two colours.
  - it does not follow the shadow of the clouds or of the hills, as the sky
    does not.
  - error against a 300-step sum, largest channel, in stops (visibility 9, 20
    and 45 km, heights 0.3 to 23 km, three azimuths, whole, half and a tenth
    of the way): looking down, sun 5 to 60 degrees, 0.05 for 95 of 100 rays,
    0.44 at worst; sun -1 to 2 degrees, 0.14 and 1.03 (ways above 100 km in 9 km
    of visibility). Looking up 0.22 for 95 of 100, 1.5 at worst (a way of
    30 km, 23 degrees up, where nothing stands).
  - the sky behind the land must be read at the true horizon then
    (`SkyAtmosphereOptions.trueHorizon`), or the two meet with a step.
- The TypeScript twins are tested against a plain sum of `mediumAt` (the light
  against a fine sum with the light in it), and the shader's own text is run
  against them.

## Examples

```ts
const haze = new AtmosphereHaze({ visibilityKm: 45 });
haze.applyToObject(scene);
haze.sync(atmosphere); // after every atmosphere change
haze.setMode(inAr ? 'fog' : 'atmosphere');
```

## Tests

- `atmosphere-haze.test.ts` — the pure terms (fade 0 at near, exactly 1 at
  far), three's REAL ShaderLib shaders (standard, physical, basic, lambert,
  phong, and points, sprite, dashed, toon, matcap) patched with the haze
  before tone mapping, shared uniform objects, chaining and its ORDER,
  distinct cache keys, idempotence, self-healing after a replaced hook (the
  new hook first, a key naming it, a custom key kept), the second-owner
  refusal, the named
  anchor error, subtree application (skips included, and a `ShaderMaterial`
  patched only when it asks), modes, sync after an
  atmosphere replacement (altitude derived), density, the veil (off by
  default, kept through a sync, mixed in after the sky lookup, bad colours
  refused), the sky balance (neutral by default, applied to the sky lookup
  before the veil, kept through a sync and shared with patched materials,
  bad gains refused), the ground (its distance along a ray, off by default,
  only shortening the way, kept through a sync, bad values refused); the
  haze without the option snapshotted (shader text over the anchors, uniform
  values, program key); with it, the twins against a sum of `mediumAt` for
  heights from 0 to 80 km, the level case (no division by zero, and no step
  just past the band), the ozone tent's mean, more haze looking down from
  20 km and less looking up to it, the start at the ground's height when a
  ground is set, the rise over a round ground, the switch
  (and its refusal without the option) and the density scale; the shader's
  own text, run as JavaScript, against the twins for ways down, level and up,
  with and without a ground, and on the switched-off and the plain haze; the
  sky view read only where its colour is drawn; the comment on balance and
  veil right above their line, with the option and without; its
  own program key, and no air at the camera worked out per pixel; the light
  along the way against a fine sum, its colour kept without a way or without
  air (the shader's text too), finite from far above the air, and
  its two tables bound with the option and not in fog mode.
- Pixels: the look-dev smoke asserts the haze changes the distant ridges
  several times more than the near city; that every changed ridge pixel
  moved TOWARD the sky just above it (direction, not only magnitude); and
  that at golden hour the hazed distance is brighter toward the sun than
  away from it, across three pixel-selection floors. The stand-in world
  draws Lambert, sprite and line materials so each patched family compiles
  under the console check.
