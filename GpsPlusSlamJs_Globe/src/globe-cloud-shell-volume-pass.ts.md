# globe-cloud-shell-volume-pass.ts

## Purpose

The spherical cloud volume's drawing pass: ONE full-screen
ray march through a cloud shell around the Earth, from about 700 km down
to the slab's ceiling, so the clouds the flat layer drew between 700 and
30 km ("almost gone" there) are volumes; mixed with the slab below its ceiling.
Behind `cloudShellVolume=1`, off by default until its look has been judged.
Moved out of the globe lab (`labs/globe/globe-cloud-shell-volume.js`) as a pure
refactor, typed, its shaders verbatim; its arithmetic is
`globe-cloud-shell-volume.ts`, the lab's per-frame wiring of it
`globe-cloud-step.ts`.

## Public API

`createGlobeCloudShellVolume(renderer, { ellipsoid, surfaceUniforms,
groundSky, atmosphere, sceneDepth, now? })`:

- `ellipsoid` the globe's; `surfaceUniforms` the surface's (the map
  `uClouds`, `uCloudCubic`, `uCloudOpacity`, the drift `uCloudLonOffset`,
  all shared as objects); `groundSky` the ground sky's `SkyAtmosphere` (the
  live field's lattice, amplitudes and anchor, which the cloud volume
  carries); `atmosphere` the space pass (`transmittance()`, the sun's
  table); `sceneDepth` the relief's depth (the Globe package's `globe-scene-depth.ts`);
  `now` the clock the ice fades in by (ms; default `performance.now`).
- `setEnabled(on)`, `enabled`; `setResolution(share)` (0.25-1 of the
  drawing buffer, RangeError outside).
- `update({ altitudeKm, shares, stations, target, deckKm, cover, cascade,
highLayer, shadow, soft })` (`CloudShellVolumeFrame`): the
  law at the altitude (`cloudShellVolumeLaw`), the weights from `shares`
  (`cloudShellVolumeShares`), the deck centred on `deckKm` (the cloud
  shell's height) and `thicknessScale` times the slab's 400 m thick, the
  chart's frame at `target` (null: nothing drawn, the chart needs a frame)
  and the two fields' bases (the law's `cells`): the slab's own at scale
  1, else the same carried anchor over the scale through `cloudLiveBasis`. Returns `{ weight, slabWeight }`.
- `render(camera, { worldFromEcef, sunEcef, sunIntensity, slabTexture,
sceneDepthWeight, disc, flatten, groundAmbient, aloft })` (`CloudShellVolumeRenderOptions`): the march into its own half-float target
  (cleared to 0, premultiplied; `disc`: the slab's `{ centre, deckY,
radiusM }` from its state, the centre null on the camera, where its flat
  deck and its haze apply), then ONE composite over the frame
  (`globe-cloud-composite.ts`, drawn on this pass's full-screen triangle) of the shell
  times its fade-in less the slab's share of the cloud the slab draws at
  that pixel (`cloudShellPixelWeight`: r = the slab's alpha over the
  shell's) plus `slabTexture` (the slab drawn this frame at its full share,
  `globe-cloud-volume-pass.ts` with `composite: false`) times the slab's
  share (0 without the texture).
  Returns whether it drew.
- `readBack(bands)`: the last shell target's mean alpha and share over 0.05
  per horizontal band (debug, slow); `alphaGrid(nx, ny, which)` a target's
  alpha at a grid of pixel centres, bottom row first (`"deck"`, `"high"`,
  `"shadow"`; zeros for the shadow while it is off); both null before a
  frame was drawn; `state()`; `redrawTables()` (the ice's tile again, for a
  caller whose compile-only frames took its draws); `dispose()`.
- The law is taken in `update` even while off (it refuses stations the
  shares would refuse); a cascade without a field is a RangeError.

## The march (twin of the slab's, on a sphere)

- The ray in the model frame (the ellipsoid as the atmosphere's ground
  sphere, km), as the Globe package's `globe-atmosphere.ts`; entry and exit of the deck's top
  and base spheres analytic; the end at the relief's depth when it was
  drawn this frame, weighted like the space pass's (`skyHandOver.weight`;
  above the 80 km edge no depth: rays end at the deck's base, and relief
  standing above the deck is covered by it; a 10 m near plane cannot
  resolve kilometres at 700 km).
- The limb: a ray whose slope through the deck (the sine of its angle
  below the deck's horizontal at entry) is under 0.03 fades out (the
  dome's horizon fade in the deck's own vertical): grazing rays cross
  thousands of km of deck in a few steps and drew a dashed white line
  along the horizon from 700 km.
- Nodes uniform, in the middle of their steps in every pixel (a shift that
  differs per pixel drew far edges as a comb); at each node the cover
  (the map at the point's geodetic latitude and longitude, B-spline at level
  0 handing over to the mips by the footprint, times the opacity, the
  volume's gain and the shell's fade-in) through the live field's threshold
  table, and the live field on the chart (`globeShellChartKm`; it and the slab's
  disc mask take the chunk's `globeShellAsin`, never the GPU's built-in asin,
  which drew every cloud twice, 0.8 km apart, on a real GPU): the two stations'
  fields, each at its own fixed cell scale, mixed by
  `cloudShellFieldWeights(cellMix)` (one field at a station), its octaves capped
  at the law's fractional count (the last one in part, so the cap never jumps),
  each faded by the footprint (the larger of the pixel's and the step's
  horizontal reach, as the slab).
- The column of the slab (`cloud-slab.ts`): thickness `T0 + H (n - th)`,
  times `thicknessScale`, the extinction divided by it (a vertical column's
  optical depth, and so the cover, unchanged); the secant step; the exact
  optical depth through the height's slope along the ray; the sun's depth
  through the column above both ends; the light integrated in closed form.
- The light is the framework's soft one, the slab's too
  (`cloud-soft-light.ts`): the columns toward the sun and the hollow are read
  with this pass's own field and flat deck (`atmSoftColumn`), where the ray
  enters a cloud. With `soft: false` it is the flat top's (`cloudTopRadiance`,
  `cloudLitRadiance`). Both take the sun at the interval's middle, by that
  point's own sun: the sun's
  transmittance from the space pass's table at the deck, the
  zenith ambient from `ZENITH_TABLE` (`globe-cloud-shell-light.ts`) by the
  sun's cosine. The slab's aerial fade (e^(-t / 60 km) a segment) by the
  law's `aerial` share: 1 at the slab's station (measured without it, the
  shell's mean alpha at 30 km read 0.48 against the slab's 0.29 at the same
  pixels, correlation 0.999), 0 high up where the space pass's veil is the
  aerial perspective.
- Scene units: the table's radiance times the sun intensity over
  `ATMOSPHERE_RADIANCE_SCALE` (the ground sky's own `atmRadianceToScene`).

## Invariants

- Nothing drawn while disabled, without a frame target, or with both
  weights 0; the slab's composite is skipped while this one mixes it.
- The mix is a premultiplied weighted sum, never one over the other, so
  the hand-over keeps the opacity (stacking 0.8 over 0.8 at weight 0.5
  reads 0.64).
- At cell scale 1 the shell's basis is the slab's vectors, copied.
- The noise: `update`'s `cascade` (`cloudShellNoiseCascade`) gives the two
  fields (fixed scales, their own lattice offsets added to the carried
  anchor) and their cos / sin weights, so the clouds morph at one speed
  from 1,050 km down to the slab's ceiling, where the field is the slab's
  own (its basis copied).
- The clouds carry the exposure in `uRadiance`.
- The high layer (off by default): `update`'s `highLayer`
  `{ on, altitudeKm, cellScale, cover, noiseShare, shadow }`; `render` draws it
  into its own target with the deck, the field (its own basis
  from the carried anchor), the look and the steps swapped
  (`drawHighLayer`, every swapped uniform put back): one sheet of streaks
  (`globe-cloud-ice.ts`), nothing until its tile is whole, then faded in; with
  `soft: false` a march. It is also drawn from below
  (`uBothSides`: a rising ray counts, and a ray that meets the ground first
  ends there; it was drawn through the Earth below the horizon, 0.19 alpha
  there, measured). The composite lays it over the clouds at full strength
  wherever the shell draws, in front from above its middle and behind from
  below (premultiplied over, `cloudLayerOver`). `alphaGrid(nx, ny, "high")`
  reads its target; `state().high` reports it.
- The shadow on the ground (`update`'s `shadow`, the strength from
  `cloudShellShadowStrengths`, and the high layer's `highLayer.shadow`):
  `shellShadow` reads, where this pixel's ray meets the ground, the cloud
  column the sun's ray from there crosses at the deck's middle, once, with
  the pass's own field, chart, drift and cover, so the shadow lies under
  the clouds it draws; its slant depth over the sun's height (floored at
  0.2), faded as the sun sets. The ground is the drawn relief where the
  scene's depth is given (the ground-sky hand-over's `uSceneDepth`), the
  model sphere otherwise: 1.3 km of relief seen at 20 degrees moved a
  sphere-placed shadow 3.6 km off its cloud.
  - The shell's shadow is drawn by a second, shadow-only pass of the same
    shader (`uShadowPass`: the march skipped, `shellShadow` written as
    black at its alpha) into its own `shadowTarget`, at the march's
    resolution, only while its strength is above 0. The composite lays it
    over the ground before both cloud layers. In the shell's alpha, as before,
    the slab's per-pixel share took it away below the slab's ceiling: 0.12 of
    the target's points shaded at 5 km, none of them on the screen (measured
    2026-10-14): the shadows seemed to vanish on zooming in.
  - The ice casts none. The high layer's march (`soft: false`) keeps its own in
    its own target, by the
    march's early exits (a ray from below a deck never crosses it, its
    case seen from the ground).
  - Measured in the targets (the screen's mean moved with the eased
    exposure and the arriving imagery): the shell's ground rows 0.122 to
    0.180 at 100 km, 0 without clouds; the high layer's 0 to 0.042 from
    2 km (thin, wispy). `alphaGrid(nx, ny, "shadow")` reads the shell's
    shadow target (zeros while the shadow is off).
- No aerial fade above the slab's ceiling (it made the clouds
  see-through from high up, 0.68 straight down at 100 km); below it the
  fade's strength is the slab's share, as the slab's own
  (`setCloudAerial`), so the two still draw alike.
- Inside the slab's disc the deck's height is measured against the slab's
  flat plane (d^2 / 2R from the frame's origin, eased in over the slab's
  first tenth of share): the flat slab and the curved shell drew the
  same clouds shifted (doubled, about 1.3 km at the disc's edge from 30
  km up). The top sphere is raised by that deck's largest rise.
- Per pixel: the shell gives up the slab's share only of the cloud the slab
  draws at that pixel; one global weight drew every cloud beyond the disc
  at 1 - the share (gone at 15 km) at an oblique pose, and a disc mask
  in its place lost the slab's fade ring. Beyond the disc the shell
  draws at every altitude, so the far horizon keeps its clouds below the
  slab's ceiling too.
- The map's mip level by the longitude's texel at the point's latitude
  (the equator's read too sharp toward the poles).
- The lab draws the shell only with `cloudNoise=live` (the field it
  reads); with the tile or hex noise the old layers draw.
- Known limits: with the cloud drift on, the noise (carried by a
  translation at the frame origin) slides against the map (a rotation
  about the pole) away from the origin; above 150 km the chart stays on
  the frame target; the under-cloud light's edge at the terminator; no
  depth-aware upsample.

## The high layer's march, to compare

With `soft: false` the high layer is a march of flat, translucent columns: its opacity falls with its density and stops at `CLOUD_HIGH_LAYER.veil`, or it draws flat sheets over the deck below it. It takes `thinLight`, the brighter of the top's light and the light from under, on both sides: it is thin ice, lit through, and the deck's underside drew it brown on a bright sky.

## Tests

- `globe-cloud-shell-volume-pass.test.ts` (Node, the real framework sky
  from `createGlobeGroundSky`, a recording fake renderer that snapshots
  the uniforms at each draw): nothing drawn while off, unframed, weightless
  or without the sun's table; the law taken while off; the march order
  (alpha-0 clear, own target, clear colour and target put back); the
  composite alone before the fade-in; the law's deck, march and look and
  the aerial fade as the slab's share cubed; the sky's basis copied for
  the slab's own field and the carried anchor for a scaled one; the
  shadow pass and its switches reset; the soft light's chunk and its place in the
  march; the ice only once its tile is whole, and no tile without it; the high
  layer's swap and every
  swapped uniform put back; the composite's slab weight only with a
  texture and the flat deck's ease; the scene depth only while fresh; the
  shared uniforms by identity; the resolution's refusals and target size;
  the read-backs; dispose. Each of these was checked to fail on a mutant
  of the line it pins.
- `globe-cloud-shell-volume-pass.cache.test.ts` (its own file: it mocks
  the framework noise module): every live-basis call of a pass, both
  scaled fields and the high layer over two frames, hands one options
  object, so the framework keeps its resolved field cached instead of
  recomputing it up to three times a frame.
- `globe-cloud-shell-light.test.ts` (the ambient table).
- `globe-cloud-composite.test.ts` (the composite's own switches and weights).
- The lab's `globe-cloud-shell-field.test.mjs` (the two-field mix keeps
  the field's spread and the cover the thresholds draw, on the
  framework's CPU twin; the plain average it replaces fails it).
- The lab's `globe-cloud-shell-volume.smoke.spec.mjs`: compiles and draws
  at 700 / 200 / 50 km and nothing with the switch off or with the tile
  noise; the seam; far clouds at an oblique pose; the descent and the cost
  (see the spec's header). The look is these smokes and the lab's shell-on
  reference capture (`GLOBE_SHOTS_SHELL=1` on
  `globe-reference-shots.smoke.spec.mjs`, adding
  `cloudShellVolume=1&cloudHigh=1&cloudShellShadow=0.5`): the default capture
  never draws the shell, since `cloudShellVolume` defaults to 0. The unit
  tests pin the uniforms (the view's included: rays, camera, sun, disc, pixel
  angle, target size, chart radius), never the pixels.
- The arithmetic: `globe-cloud-shell-volume.test.ts` and
  `.property.test.ts`.

## At a low sun

- The sky's light on a cloud holds the floor the land has
  (`globe-cloud-fill.ts`; `groundAmbient` is the app's own light on the land;
  none of it for a camera on the street, `aloft` 0),
  and the sun lights the deck a little longer than the ground.
- Far clouds are read by the pixel's size on the deck (`globe-cloud-far.ts`).
- Both by the sun over each ray's clouds: none from 20 degrees up, none in the
  look before (`soft` false). They cost arithmetic only, no texture read.
