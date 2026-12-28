# sky-atmosphere.ts

## Purpose

`SkyAtmosphere`: a physically based sky a three.js scene owns. One
atmosphere yields the visible sky, the image-based light
(`scene.environment`), the sun light's colour and intensity, the horizon
colour for `scene.fog`, and the auto-exposure, all on one scale.

## Public API

- `new SkyAtmosphere({ scene, renderer | device, visibilityKm = 60,
observerAltitudeKm = 0.2, sunIntensity = 1 })` — adds `sky` to the scene.
  Throws `SkyAtmosphereUnsupportedError` without float render targets (keep
  the fallback sky), `TypeError` without renderer or device, `RangeError` for
  a bad visibility.
- `setSun(direction)` — any non-zero finite vector toward the sun (+y up).
  First call renders all three LUTs; later calls only the sky view; an
  unchanged sun does nothing.
- `setVisibilityKm(km)` — rebuilds every LUT.
- `observerAltitudeKm` (getter) and `setObserverAltitudeKm(km)`: the observer's
  height in [0, 100) km; re-renders the sky view and re-bakes (the transmittance
  and multi-scattering tables cover every height), rescales (the sun-relative
  unit is the reference sun's transmittance from the observer); an unchanged
  height is free; synchronous like `setSun` unless staged; `RangeError` before
  any change. The haze follows through its `sync()`.
- `setCloudCoverage({ glsl, uniforms } | null)` and
  `setCloudDiscRadius(radiusM | null)`: the slab's coverage map and disc around
  the camera (`cloud-slab.ts.md`), kept across modes and handed to a slab made
  later like the scene depth; the radius validated before it is kept.
- `setCloudDiscCentre({ x, z } | null)`: the slab disc's centre in the world, or
  the camera (null, the default), kept across modes like the disc; validated
  before it is kept.
- `setCloudAerial(strength | null)`: the slab's aerial strength
  (`setCloudSlabAerial`), kept across modes like the reach, validated before it
  is kept.
- `setCloudLowSun({ fill, dip } | null)`: the slab's light at a low sun
  (`setCloudSlabLowSun`), none by default, kept across modes. RangeError as
  there.
- `setCloudSoftLight(soft)`: the slab's soft light (on by default) or, with
  false, the flat top's (`setCloudSlabSoftLight`), kept across modes.
- `setCloudReach(reach | null)`: how far out the slab draws
  (`setCloudSlabReach`), kept across modes and handed to a slab made later like
  the disc; validated before it is kept; null the default.
- `setCloudSceneDepth(depth | null)` (F2c): the scene's depth for the slab,
  kept across modes and handed to a slab made later; the sheet and the
  dome ignore it; no GPU work (`cloud-slab.ts.md`).
- `rebuild: 'staged'` (constructor option; default `'immediate'`),
  `stepRebuild()` → `RebuildStage` and `rebuildPending` (getter) — for a
  page that renders every frame: setters only record the change, and
  `stepRebuild()` once a frame does at most ONE stage of a pass: `'luts'`
  (the tables), `'waiting'` (the asynchronous read not done yet), `'read'`
  (the horizon and the exposure), `'bake'` (into one reused target), or
  `'idle'`. Immediate mode is unchanged and its `stepRebuild()` is always
  `'idle'` (OsmDemo never calls it).
- `redrawTables()`: the tables drawn again, re-measured and re-baked, as
  after a context restore (staged: the pass recorded for `stepRebuild()`),
  for a caller whose compile-only frames took their draw (the demo's globe
  switch asks its globe's ground sky only, never the city's sky).
- `configure({ sunDirection?, visibilityKm?, cloudCover?, cloudMode?, cloudSlabSteps?, sunThroughClouds?, skyBalance? })` - all at once,
  ONE rebuild or re-bake (a preset change); validates everything before
  changing anything. `setSun`, `setVisibilityKm`, `setClouds` and
  `setSkyBalance` delegate to it. A sun, a visibility and a sky balance in
  one call cost one rebuild, whose bake already takes the new balance; a
  balance alone one bake, the same balance nothing (a blend of looks moves
  all three on every sun step; `sky-atmosphere.test.ts`, "configure with
  the sky balance").
- `setHorizonVeil(colour | null, riseDeg = 0, strength = 1)` and
  `horizonVeil` (`{ colour, riseDeg, strength }`): `strength` in [0, 1]
  weights the veil for a blend of looks, and `colour` is PREMULTIPLIED by
  it (the shader keeps `1 - strength * w` of the sky and adds
  `colour * w`), so a blend passes `sum(w_i * s_i * c_i)` with strength
  `sum(w_i * s_i)` and never divides; strength 1 is the plain mix below,
  0 with a black colour no veil. `null` zeroes the colour too. Mixes the
  VISIBLE sky toward a scene-linear colour near the horizon, fully at and
  below it and falling off over `riseDeg` degrees above it
  (`horizon-veil.ts`), so a haze veil on the ground meets a sky of its own
  colour at the horizon. The environment bake never gets it (its own
  uniforms stay off), so the scene's image-based light is unchanged.
  `null` or a rise of 0 switches it off. Validated before any change
  (channels finite and ≥ 0, rise in 0..90; `RangeError`). Uniforms only.
- `setSkyBalance(gain | null)` and `skyBalance`: a per-channel gain on the
  sky's own radiance (before the clamp and the horizon veil), in the
  visible sky AND the bake, through one shared uniform `atmSkyBalance`, so
  the surfaces' image-based light takes the same cast. A look tool: it
  moves the model's twilight colour (mauve after sunset) toward a chosen
  one; a gain of luminance 1 leaves the exposure where it was. `null` (the
  default) is (1, 1, 1). A change re-bakes (staged: marks the bake due);
  the same gain again, or a gain before the first sun, bakes nothing.
  Validated before any change (channels finite and ≥ 0; `RangeError`).
  The haze takes the same gain through `AtmosphereHaze.setSkyBalance`,
  which the app calls too. The dome's own clouds take the gain; the
  fly-through sheet and slab clouds do not, since they light from the raw
  sky-view table (`cloud-sheet.ts`). The gain is GPU-only: the CPU-side
  measurements (`skyIlluminance`, the auto-exposure, `horizonColour()`)
  read the raw sky-view table, so a gain whose luminance is not 1 moves the
  sky on screen without moving them.
- `setExposureCompensation(ev)` — EV on top of the auto-exposure; no GPU work.
- `autoExposureAdaptation` (getter) and `setAutoExposureAdaptation(a)` — the
  auto-exposure's adaptation (default 0.75), recomputed at the last
  illuminance; no GPU work; `RangeError` outside [0, 1] before any change.
  The caller re-reads anything that copied the exposure (OsmDemo's rig does).
- `setClouds({ cover })`: 0…1, the share of sky clouded (a quantile threshold,
  `cloud-layer.ts`); re-bakes the environment only (the LUTs do not depend on
  clouds); unchanged cover is free. Cover does NOT dim the sun light itself; the
  cloud shadow patch ([`cloud-shadow.ts.md`](cloud-shadow.ts.md)) dims it per
  pixel in the lit materials instead.
- `cloudMode` (getter) and `configure({ cloudMode: 'dome' | 'sheet' | 'slab' })`: where the
  clouds are drawn. `'dome'` (the default) is the sky's own layer and adds
  nothing to the scene. `'sheet'` adds the fly-through sheet
  ([`cloud-sheet.ts.md`](cloud-sheet.ts.md)) to the owned scene and clears the
  VISIBLE sky's cloud threshold (its own uniform object), so there is one
  layer, not two. The environment bake keeps the real threshold in both
  modes, so reflections and the diffuse light do not change with the mode,
  and a mode change needs no re-bake. `dispose()` removes and frees the
  sheet. An unknown mode is a `RangeError` before anything changes.
  - `'slab'` adds the ray-marched volume instead
    ([`cloud-slab.ts.md`](cloud-slab.ts.md)), with the same uniforms and the
    same cleared visible threshold. A mode change removes the current cloud
    mesh before adding the next, so there is never more than one.
  - `configure({ cloudSlabSteps })` (8/16/24/32, default 16) is the slab's
    cost knob. It is validated first, kept across modes, applied to a live
    slab as a new program and to a later slab at creation. No re-bake.
- `configure({ sunThroughClouds: { discExponent?, aureole?, silverLining? } })`
  and the getter `sunThroughClouds` ([`cloud-sun.ts.md`](cloud-sun.ts.md)), one
  knob per effect: the disc behind a cloud keeps T^k of itself (`discExponent`
  k); thin cloud glows a few degrees around the sun (`aureole`, the narrow
  lobe's strength) and thin backlit edges brighten further out (`silverLining`,
  the broad lobe's), on the dome and the slab. All 0 (OFF) by default, so no
  app's sky changes unasked; the look-dev page uses 4, 1 and 1. A field not
  given keeps its value; each must be finite and ≥ 0, and an unknown key (a
  misspelling, the first cut's `forward`) is refused (`RangeError` before any
  change). No knob re-bakes: the bake has no disc, and its own lobes are zero,
  so the glow never reaches the scene's image-based light (in the bake it had
  lit the ground +17 levels at noon). The other uniforms are shared with the
  bake, the sheet and the slab. The disc reads the REAL threshold in every mode
  (`atmCloudSunThreshold`, the same object as the bake's) and the visible sky's
  own `atmCloudAnchored` (0 in dome mode, 1 in sheet and slab mode; the bake
  keeps 0).
- `cloudTransmittanceToward([x, y, z], viewer = point)`: the share of the
  sun reaching a world point through the clouds the sky draws for a camera
  at `viewer`: the column model on the CPU
  (`cloudColumnTransmittanceToward` on the live noise texture's data, the
  real threshold and the drift, weighted by the mode's far fade or horizon
  fade and the aerial melt, as the cloud shadows are); 1 before the first
  sun and in a clear sky; `RangeError` for a non-finite point or viewer. The look-dev page's "sun light dims" switch uses it.
- `cloudUniforms` (getter): the noise texture, the real threshold, the
  drift offset, the hex and live switches, the live lattice and basis, the visible sky's anchor (0 dome, 1 sheet and slab) and
  the far fade, as the uniform objects themselves, for the cloud shadow
  patch ([`cloud-shadow.ts.md`](cloud-shadow.ts.md)).
- `advanceClouds(seconds, windKmPerSecond = 0.012, along = [1, 0.35])` -
  drift; no GPU work; every argument validated (finite, seconds ≥ 0).
  `along` is the direction the offset moves in the scene's (x, z), per km of
  wind; the clouds on screen move against it, so a caller with a real wind
  passes the unit vector toward where it comes from (OsmDemo's live weather).
  The default is the drift every caller had before. The offset wraps at
  `CLOUD_NOISE_PERIOD_TILES` (13), where the hex-tiled field repeats, not
  at one tile.
- `configure({ cloudHex })`: the big-shape octave hex-tiled: the shared
  `atmCloudHex` uniform (sky, bake, slab; no new program), the cover's threshold
  from the hex field's own table (`hexCloudThreshold`), the bake following as
  for a cover change, and the CPU twins (`cloudTransmittanceToward`,
  `cloudShadowToward`) reading the hex field. A `CloudShadow` follows at its
  next `sync`. RangeError for a value that is not a boolean. Since the live
  noise came, the same as `cloudNoise` 'hex' (true) or 'tile' (false).
- `configure({ cloudNoise })` and the `cloudNoise` getter: 'tile' (the default),
  'hex' or 'live', the per-octave live noise that never repeats in view
  (`cloud-live-noise.ts.md`). Uniforms only (`atmCloudHex`, `atmCloudLive`; no
  new program), each mode's own cover threshold, the bake following, the CPU
  twins reading the same field. The lattice texture (1 MB) is made at the first
  switch to live and freed by `dispose`. `cloudNoise` wins over `cloudHex`.
  RangeError for an unknown mode.
- `setCloudNoiseAnchor({ originKm, rotationRad })` and the
  `cloudNoiseAnchor` getter (a copy): where the scene's origin lies on
  the live noise's plane (km, float64, unwrapped) and the scene's rotation
  on it; written into `atmCloudLiveBasis` in place (every material and
  shadow holds those objects). `advanceClouds` moves the anchor as it
  moves the offset (the wind along x, 0.35 of it along z, turned by the
  rotation). RangeError for a non-finite anchor. The tile and hex modes
  ignore it.
- `configure({ cloudRepeat })` and the `cloudRepeat` getter: how often the cloud
  pattern repeats in its 24 km tile, a whole number from 1 (the default), so
  the tile still closes. Clouds and their shadows are that much smaller at the
  same cover; large numbers show the repetition. Uniform only
  (`atmCloudRepeat`), the CPU twins and the bake following; the live noise
  ignores it. RangeError otherwise.
- `configure({ cloudNoiseFineGain })` and the `cloudNoiseFineGain` getter: the
  live noise's amplitude ratio from octave 2 on, in (0, 1), 0.5 by default; the
  amplitudes written in place into `atmCloudLiveAmp` (no new program), the CPU
  twins following, the bake too in live mode. RangeError outside (0, 1).
  `atmCloudLiveMarchOctaves` (in `cloudUniforms`, 5 by default:
  `CLOUD_LIVE_NOISE.marchOctaves`) is the octaves the slab's march reads at
  most; `setCloudNoiseAnchor` writes the basis into kept objects (no allocation
  a frame).
- `applySunLight(light)` — colour (chroma) and intensity
  (`sunIntensity × exposure × model intensity`).
- `horizonColour()` — the sky at the drawn horizon (dir.y =
  `horizonClampDirY`, where the sky and the haze clamp), azimuth-averaged,
  in scene units (for `scene.fog`).
- `skyLight()`: the clear sky's light on level ground without the sun, in scene
  units, balance included: what the baked environment gives a matte surface
  facing up, times π. For a page that matches another renderer's ground.
- Getters: `sky`, `visibilityKm`, `exposure`, `radianceToScene`,
  `sharedUniforms`, `skyReadbackFailed` (the driver refused the sky-view
  readback: horizon colour stale, sky illuminance from the CPU estimate).
- `readLutTexel(lut, x, y)` — for the look-dev parity check.
- `dispose()` — frees everything, clears `scene.environment` if it is still
  ours, restores the `environmentIntensity` it found, removes the sky.
- `SkyAtmosphereOptions.trueHorizon` (off by default): the visible sky below
  the horizon repeats the sky just above the TRUE horizon, not just above
  level (`SKY_TRUE_HORIZON_FRAGMENT_GLSL`), for an observer km up. The bake
  never changes.
- `SkyAtmosphereOptions.environment` (on by default): `false` bakes no
  environment and leaves `scene.environment` and `environmentIntensity` to
  the caller. For a sky in a scene of its own whose materials take no light
  from it (the globe's ground sky): each rebuild is then one PMREM filter
  cheaper, a staged pass ends with its `'read'`, and a change that only the
  bake follows (cloud cover, sky balance) leaves nothing to do. The visible
  sky, the horizon and the exposure are the same.
- Options are validated BEFORE a device is built or kept: visibility,
  `observerAltitudeKm` in [0, 100), `sunIntensity` positive; a throw
  disposes a caller-supplied device.

## Invariants & assumptions

- **The staged rebuild** (F2b): a pass is the tables, then the read, then
  the bake, one per `stepRebuild()`. A change during a pass is recorded and
  applied by ONE further pass after it (the medium flag ORs), so a change
  every frame delays the sky by at most two passes and never starves the
  bake. A context restore abandons the pass in flight (its read cancelled)
  and records a full one; `dispose()` cancels a read in flight. Staged and
  immediate measure the same sky identically (a test compares them).
- One scale: `radianceToScene = sunIntensity × exposure / (T_ref × 1000)`.
- Exposure = auto-exposure (partial adaptation, `atmosphere-exposure.ts`)
  × 2^compensation. It scales natural light only; `renderer.toneMapping` and
  `toneMappingExposure` are the caller's and untouched, so emissive materials
  (OsmDemo's heat grid) keep their grading.
- The environment is baked WITHOUT exposure (its own scale uniform) and
  WITHOUT the sun disc; `scene.environmentIntensity` applies exposure once.
  The first draft baked exposure in as well, which squared it on every lit
  surface; a test pins the fix.
- **The bake carries `ENVIRONMENT_BAKE_GAIN` (1024) and neither the exposure nor
  `sunIntensity`**; `environmentIntensity` is `sunIntensity × exposure ÷ gain`,
  so the gain's half-float window holds for any intensity and a lit surface
  receives bake × intensity = `radianceToScene`. **The environment texture is
  therefore in gain units**: three applies `environmentIntensity` only to
  Standard, Lambert and Phong materials with no `envMap` of their own, so a
  consumer that uses the texture directly (a `material.envMap`, a
  `scene.background`) would render it 1024× too bright. No such consumer exists
  today. Why the gain: exposure-free twilight values (6.8e-6 at −6°) sit below
  the smallest normal half float (6.1e-5), which a GPU may flush to zero in the
  half-float cube. Measured headroom: 113× above that at −6°, 52× below
  `ATMOSPHERE_MAX_SCENE_RADIANCE` for the glow next to a 10° sun; any gain from
  ~36 to ~53 000 passes both.
- **A failed sky-view readback** takes the sky illuminance from
  `skyIlluminanceCpu` (the fallback sky's estimate) for a sun no lower than
  −6°, so the exposure is right at every sun down to civil dusk and held at
  the civil-dusk value below it, rather than using one illuminance floor that
  gave every set sun the same exposure. Bounded: the
  exposure at −6° and below is about π·(1/5.3e-5)^0.75 ≈ 5000 (the old
  floor's 560 left civil dusk ~3 EV dark). The estimate's Ψ grid is built
  once per air (`psiLookupFor`), so a call costs ~5 ms, not ~23.
- Generate-then-dispose for the environment, so a throw leaves the previous
  map in place.
- Every material shares the same uniform objects (spread, never cloned).
  `AtmosphereHaze` does NOT share them: it copies them in `sync`, so a
  disposed and rebuilt atmosphere never leaves patched materials stale.
- The visible sky clamps its LUT lookup just above the horizon
  (`atmHorizonClampedDir`, the same clamp the haze uses; with `trueHorizon`
  just above the true one, to meet a haze with `alongView`); the environment
  bake does not, so the ground's bounce stays in the IBL.
- Context restore rebuilds everything; so does `redrawTables()`.
- `scene.background` is not touched; the sky mesh (render order −1e6,
  depthWrite false, never culled) replaces it.

## Examples

```ts
const atmosphere = new SkyAtmosphere({ renderer, scene, sunIntensity: 1.1 });
atmosphere.setSun(sunDirection({ elevationRad, azimuthRad }));
atmosphere.applySunLight(sunLight);
scene.fog = new THREE.Fog(atmosphere.horizonColour(), near, far);
```

## Tests

`sky-atmosphere.test.ts` (fake device): refusal without float targets, GPU
work only on change, dispose-then-replace, exposure compensation without GPU
work, exposure-free bake, the bake gain against both half-float ends (CPU
sky at −6° to −3°, single-scattering glow next to a 2° to 90° sun), a failed
readback exposed from the CPU estimate (−1°, −3°, −6°, held below),
auto-exposure response, sun light, horizon colour,
context restore and the redraw request, sky mesh flags, disposal; the observer's setter (sky view
only, the rescale, free when unchanged, refusals); the staged rebuild (one
stage per step, the same exposure as immediate, the reused target, a change
in flight, the medium, a device without the optional calls, a failed read,
context restore, dispose, the immediate default untouched); `environment:
false` (no bake and the scene untouched in both modes, the same exposure).
