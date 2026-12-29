# cloud-slab.ts

## Purpose

The cloud SLAB: the dome layer's clouds as a thin volume between 1.8 and 2.2 km,
ray-marched per pixel, a third `cloudMode` to A/B against the sheet on the
look-dev page. The noise sets each column's thickness, so the cover keeps
meaning share of sky from the zenith, and a camera inside the layer sees a
whiteout instead of the sheet's dissolve.

This file holds the constants, the CPU twin of everything the shader
computes, the shader and the mesh. `SkyAtmosphere` owns the mesh and adds
it only in `cloudMode: 'slab'`.

## Public API

- `CLOUD_SLAB`: the column's constants spread in (`CLOUD_COLUMN`,
  [`cloud-column.ts.md`](cloud-column.ts.md): base 1800 m, top 2200 m,
  extinction σ 0.02/m, base ramp b 50 m, height scale H 1000 m per noise unit,
  the sun's elevation floor 0.1), plus the radius (the sheet's 24 km), the sun's
  path factor k 0.25, `maxMarchM` 22 km, the early-exit transmittance 0.01, the
  level-ray limit, the spacing's blend height above the top `uniformBlendM` 25
  m, the in-segment light's series limit `lightSeriesX` 1e-2,
  `forwardKnownFactor` 5 (the forward glow fades out between 5x the early exit's
  transmittance and the exit, τ 3.0 to 4.6), and `defaultSteps` 8 (no difference
  worth the cost showed against 16-32).
- `CLOUD_SLAB_STEPS`: the step counts the shader is built for, 8/16/24/32
  (the look-dev page offers 8 only; the others stay as the quality
  reference, 8 against 32 in the tests).
- `cloudSlabCumulativeM(h, b?)`, `cloudSlabThresholdThicknessM(σ?, b?)`,
  `cloudSlabThicknessM(noise, threshold)`: the column model, re-exported
  from `cloud-column.ts` (shared there so the sky's GLSL can use it without an
  import cycle; see its sidecar).
- `cloudSlabZenithOpacity(noise, threshold)`: 1 - e^(-σ·Q(T)).
- `cloudSlabInterval(y, dir, sceneM = Infinity, reach = CLOUD_SLAB_REACH)`:
  the analytic part of the ray inside the slab and the reach's far fade,
  ended at the scene distance `sceneM` (F2c), `{ inM, outM }` or null. Throws `RangeError` for a non-finite
  height, a zero or non-finite direction, or a negative or NaN `sceneM`.
- `cloudSlabUniformShare(y)`: how far a camera at height y has turned the
  spacing from quadratic (0: at or below the top) to uniform (1: from
  `uniformBlendM` above it), a smoothstep between.
- `cloudSlabStepCount(steps, L, horizontal)`: the steps a ray of horizontal
  part `horizontal` takes over L metres: `steps`, and for a flat ray one per
  `flatStepM` (300 m) of ground, at most `flatStepsFactor` (2) times as many. A
  real number, so nothing jumps where it grows.
- `cloudSlabNodes(n, L, jitter = nodeShift, share = 0, count = n)`: the march's
  nodes over [0, L]: the entry, one node `jitter` of the way through each of the
  `count` steps (in the spacing u² mixed toward u by `share`), the exit; n + 2
  at `count` n. The shader draws the default, `CLOUD_SLAB.nodeShift` 0.3;
  another `jitter` measures how much a result depends on the placement. Throws
  `RangeError` for a step count outside `CLOUD_SLAB_STEPS`, a `count` outside n
  to 2n, a bad length, or a jitter or share outside [0, 1].
- `cloudSlabOccupied(da, db)`: the fractions [fa, fb] of a segment under a
  column top that is linear between its ends (the secant step), or null.
- `cloudSlabStepOpticalDepth(y, dirY, t0, t1, T)`: the step's optical
  depth, integrated exactly in height (σ·|ΔQ|/|dirY|); nearly level rays
  sample the step's middle.
- `cloudSlabSunTransmittance(h, T, sunY)`: the sun reaching height h of a
  column through the column above it; at most 1.
- `cloudSlabSunOpticalDepth(h, T, sunY)`: its exponent, never negative.
- `cloudSlabInStepLight(τ, sunA, sunB)`: the sunlit share of a segment's
  opacity, ∫ e^(-τu) R(u) dτ with the reach log-linear between the ends;
  τ·(e^(-sunA) - e^(-sunB-τ)) / x, x = τ - sunA + sunB, with a series below
  `lightSeriesX`. Equals 1 - e^(-τ) at full reach.
- `cloudSlabSourceRadiance(sunT, cosToSun, density, zenith, sunY, reach)`:
  the sheet's top radiance at reach 1, the dome's underside at reach 0,
  mixed linearly.
- `cloudSlabLod(t, pixelAngle, step, dirHorizontal)`: the noise's level
  of detail from the pixel footprint or the step's horizontal skip. The
  GLSL's twin only at the sky's `cloudRepeat` 1: the GPU counts the repeated
  texels, this march (run only by tests) has no repeat.
- `cloudSlabRenderOrder(y)`: -1 at or below the base, +1 inside and above.
- `cloudSlabFarWeight(horizontalM, reach = CLOUD_SLAB_REACH)`: the
  reach's far fade, as a weight; `RangeError` for a bad reach.
- `CLOUD_SLAB_REACH`, `CloudSlabReach` and `assertCloudSlabReach(reach)`: how
  far out the slab draws, `{ farStartM, farEndM }` horizontal from the camera;
  the default is the sheet's far fade (14 to 21 km), which the look-dev page's
  30 km far plane and the mesh's 24 km radius were sized for. The check throws
  `RangeError` unless 0 <= start < end, both finite. `cloudSlabMarch`'s input
  takes an optional `reach` too.
- `cloudSlabMarch(input)`: the shader's march on the CPU (its `light` may
  carry `aureole` and `silverLining`, the two lobes' strengths: after the march it adds
  E·phase·τe^(-τ) of the marched depth, weighted by alpha over the opacity
  and faded out before the early exit), returning the
  weighted `alpha`, the unweighted `opacity`, the premultiplied `colour`
  (with `light`) and `stepsTaken` (segments marched, at most
  the step count + 1).
- `CLOUD_SLAB_FRAGMENT_GLSL`: the march (the vertex shader is
  module-private and only covers the pixels).
- `createCloudSlab(uniforms, steps = 16)`: the mesh, reading the given
  uniform objects (the sky's LUTs, sun, scale and cloud uniforms) plus its
  own ray uniforms, which `onBeforeRender` sets from the rendering camera
  and viewport.
- `setCloudSlabSteps(slab, steps)`: the step count, as a define (a new
  program); `RangeError` before any change for a count it is not built for.
- **The coverage map and the disc**, both opt-in by defines, so without them the
  slab is today's (a test pins the march unchanged under a constant threshold).
  The shared rule, its helpers and its GLSL live in
  [`cloud-coverage.ts.md`](cloud-coverage.ts.md) (the shadow uses the same):
  - `cloudSlabMarch`'s `thresholdAt(xM, zM)`: the threshold read at each
    node (both ends of a segment), the twin of the shader's
    `atmCloudThresholdAt`. A camera inside its own disc carries a sliver of
    cloud in its first segment by design (nodes are point-sampled).
  - `setCloudSlabCoverage(slab, coverage | null)`: the caller's chunk
    (defining `float atmCloudCoverageAt(vec2 xz)`) inserted
    (`withCloudCoverage`), the define `ATM_CLOUD_COVERAGE`; the local cover
    times `atmCloudCover` becomes the column's threshold. `RangeError` for
    a chunk without that function. A new program on each change.
  - `setCloudSlabRadius(slab, radiusM | null)`: the disc
    (`ATM_CLOUD_DISC`, `atmCoverDiscM`); a new program only when it is
    turned on or off.
- `setCloudSlabDiscCentre(slab, { x, z } | null)`: the disc's centre, a world
  point or the camera (null, the default); a uniform, read only with the disc
  on.
- `setCloudSlabAerial(slab, strength | null)`: how much of the aerial fade
  applies, the uniform `atmSlabAerial` (0 none: the clouds at their opacity at
  any distance; 1, the default and null: alpha x exp(-distance /
  `CLOUD_LAYER.aerialKm`) as before). For a page that mixes the slab with
  another drawer of the same clouds, so both fade alike. `cloudSlabMarch`'s
  `aerial` option is its twin. RangeError outside 0..1.
- `setCloudSlabLowSun(slab, { fill, dip } | null)`: the soft light at a low sun
  over a ground lit by more than the real sky: the least luminance of the sky's
  light (LUT units) and how much longer the deck has the sun (a sine). Two
  uniforms, 0 by default. `assertCloudSlabLowSun`: RangeError for a fill under
  0 or a dip outside 0..1.
- `setCloudSlabSoftLight(slab, soft)`: the slab's light, the uniform
  `atmSlabSoft`: the soft one (1, the default; `cloud-soft-light.ts.md`), or
  with `false` the flat top's, to compare. No new program. `cloudSlabMarch`'s
  `light.soft` is its twin, off when omitted.
- `setCloudSlabReach(slab, reach | null)` (R1): the uniform `atmSlabReach`
  (the far fade's start and end, and the march cap, which grows with the
  end so it never ends the clouds first) and the mesh scaled out
  horizontally by `farEndM / 21 km` so it still covers the fade's end; null
  restores the default and the scale 1. A uniform, never a new program.
  The globe lab sets it to the volume's disc; the look-dev page never
  calls it.
- `setCloudSlabSceneDepth(slab, depth | null)`: the scene's depth texture, or
  none. With one, the define `ATM_SLAB_SCENE_DEPTH` ends the march at the scene
  (its point through the same inverse projection as the ray; a depth of 1 is
  cleared) and the depth test is OFF; without one the slab is unchanged. Only
  the switch between depth and none builds a program; another depth is a
  uniform. `TypeError` for a mesh that is not a slab.
  - **Why the depth test goes off:** the slab is a back-faced prism, so
    under the depth test a ridge in front of the prism's FAR face hid the
    whole pixel, the cloud in front of the ridge with it.
  - **The caller's duties:** the depth covers the slab render's viewport,
    and it is not attached to the target the slab draws into (reading an
    attached depth is a feedback loop).
- Types: `Vec3`, `CloudSlabSteps`, `CloudSlabMarchInput` (its `light` is
  `{ sunTransmittance, sunDir, zenith, aureole?, silverLining? }`),
  `CloudSlabMarchResult`.

## Invariants & assumptions

- **The view ray comes from the pixel** (`gl_FragCoord`, the inverse
  projection, the camera's world matrix and the viewport of the current
  render), never from the mesh's interpolated position: M1 measured 24 km
  triangles breaking with the eye 0.5 m away. The mesh only has to cover the
  right pixels: a prism of the sheet's ring disc as caps (top facing up,
  bottom facing down) and a 48-segment wall, every face outward, drawn
  `BackSide` so the far inside shows from below, inside and above.
- **Occlusion without a depth texture:** the scene never reaches the base,
  so the depth test against the back faces is enough (as for the sheet).
- **Draw order:** -1 from below, +1 from inside and above, one frame late
  (as for the sheet).
- **The march reads the column at NODES and takes its top as linear between
  them**: per segment the part under that top (the secant step), its exact
  height integral, and the light integrated over it in closed form. From above
  one sun reach per slice drew contour layers where a cloud top crossed a slice
  (a field report); measured at 8 steps the new march has 4-23x less layer bias
  than the old one from above at steep views; at 16 it stays within 1.15x of the
  old 16 from below and inside. The gate holds these claims on eight of the 31
  measured poses (four of the ten from above, four of the 21 from below and
  inside). Whoever changes the march or the slab shader runs all 31:
  `CLOUD_SLAB_FULL_GRID=1 pnpm run test:unit
src/visualization/atmosphere/cloud-slab.test.ts` in the framework.
- **The nodes sit alike in every pixel**, at 0.3 of their steps
  (`nodeShift`); the entry and the exit never move, so the segments always tile
  the interval and a uniform column's opacity is exact at any placement.
  - **Why not a shift per pixel** (interleaved gradient noise): near the horizon
    a step spans kilometres of ground, so neighbouring rays hit or missed a
    cloud's edge, a comb against a bright sky.
  - **Why more steps on flat rays:** with 8 alone, far edges seen from inside
    the layer come out as flat tongues. The count grows smoothly: a node that
    joins comes in at the exit, or a line would cross the clouds.
  - **Why 0.3:** of 0.3, 0.4, 0.5, 0.6 and 0.7 the nearest to the 1024-step
    reference at 8 steps, summed over ten views at two suns; 0.5 fails the
    level view from 1.9 km at 16 steps.
- **Spacing:** quadratic below and inside (crowding at the base or the camera),
  uniform above the top (every ray crosses the whole slab), a smoothstep over
  `uniformBlendM` between, so the camera crossing the top does not jump.
- **The in-segment light has no positive exponent** (e^|x| would reach e^20
  from below, where the reach grows faster than the view dims), and runs in
  highp: near x = 0 it cancels, and the series takes over below
  `lightSeriesX` (float32 within 1e-5 of float64 there).
- **Cost:** N steps make N + 2 noise reads (twice that in texture reads)
  per pixel: 10 (20) at the default 8, 18 (36) at 16;
  a flat ray up to 18 (36) at the default (from the street the lowest 10°
  of the sky);
  two more than the point-sampled march, plus one exp and one division per
  segment, plus the hoisted light
  (3 sky-view and 3 transmittance reads: `atmCloudLit` twice and
  `atmCloudTopLit` once, each one of each; the two `atmCloudLit` calls read
  the same texels). On SwiftShader at 1280×800 a slab
  frame took 0.66 s (the smoke's log); the real cost is the owner's GPU.

- **Cover means share of sky, from the zenith.** σ·Q(T0) = ln 2, so a column at
  the threshold is half opaque straight up and opacity rises with the noise; the
  share of columns above one half is the cover. Off zenith the path grows as
  1/sin(e), so a low view reads cloudier than the sheet at the same cover
  (physically right).
- **The step count does not change a vertical ray's opacity**, because each
  step's optical depth is the exact height integral of its column. The
  drawn alpha carries the far and aerial weights, per sample, so it does
  (slightly).
- **Already resolution-aware (measured):** the noise is
  a mipmapped texture, so "octaves finer than the footprint become their
  mean" is the level of detail, and the level takes the larger of the
  pixel's footprint and the ground a step skips. At the default 8 steps the
  step term is the larger one wherever the clouds are drawn; projecting
  the pixel's footprint onto the slab's planes changed the level only at
  3-5° up, where the far fade has hidden the clouds, and the horizon
  shimmer read the same to two decimals, so it was not adopted. The slab
  has no domain warp to hoist out of the march.
- **The noise is read through its footprint**: `atmCloudNoiseFootprint` gets the
  larger of the pixel's and the step's footprint; the tile and hex take it as
  the level of detail above, the live noise fades each octave to its mean by it
  (`cloud-live-noise.ts`). The coverage threshold's table follows the noise
  switch (`atmCloudNoiseMode()`), and `setCloudSlabCoverage` writes all three
  tables.
- **The weights go on the contribution, not on the extinction**, so the far
  fade reaches 0 for any thickness.
- **The forward glow is added once, after the loop** (`atmCloudForward.x + .y > 0`):
  the marched depth τ = -ln T, the samples' weight alpha/(1 - T), and a fade
  from 5x the early exit's transmittance down to the exit, past which τ is
  unknown (an early-exited thick cloud would otherwise glow at τ 4.6). A few
  ALU and one transmittance read per pixel: x1.05 frame time on SwiftShader
  with the disc term (the look-dev smoke's on/off ratio).
- **2.5D, not 3D:** a 2D noise field times a vertical profile. Flat bases,
  tops rising with the noise, a flat deck at the top at high cover (5.7 %
  of cloud columns at cover 0.5, 33 % at 0.9, measured).
- **The light is soft by default** (`cloud-soft-light.ts`): the clouds toward
  the sun shade a cloud, read where the ray enters it, at most 4 columns twice a
  ray. The flat top's light below is what `setCloudSlabSoftLight(slab, false)`
  draws.
- **The flat top's light is the sheet's model with depth**, with no branch on the
  view direction. Toward the sun the forward lobe makes undersides brighter than
  tops (measured 0.81 against 0.51 at noon), so "tops are brighter" holds
  AWAY from the sun only.
- **The CPU twin cannot reproduce GL mips**, which are
  implementation-defined; its sampler takes the level of detail and may
  ignore it.

## Example

```ts
const m = cloudSlabMarch({
  camera: [0, 18, 0],
  dir: [0, 1, 0],
  steps: 16,
  sample: (x, z) => noiseAt(x, z),
  threshold: cloudThreshold(0.5),
});
m.opacity; // the column's opacity straight up
```

## Tests

- `cloud-slab.test.ts`: the constants' relations; Q's continuity; T0 at
  ln 2 for any ramp; the column's half opacity, monotonicity and reach; the
  cover as the share of opaque zenith columns on the shipped noise (± 0.05
  at 0.2/0.5/0.8); the edge slope against the dome's; the flat-top share;
  the interval's cases; the nodes, the spacing share and the secant step;
  the exact step integral against a brute-force one; the light's two ends
  and its cap at 1; the in-segment light against its integral for either
  sign of x and in float32; the march's vertical opacity at every N (from
  below and above), early exit, cover 0, 8 against 32 steps over seeded
  rays, tops against undersides away from the sun (measured over k), the
  nodes it reads, and its error against the reference path (the replaced
  point-sampled march at 1024 steps, pinned to it at the shipped counts)
  from above, below and inside per pose and sun; the level of detail; the
  draw order and far weight; the scene depth (the interval ended at the
  scene, none behind a nearer ridge, its refusals; the GLSL block behind its
  define; the setter's define, texture, depth test and program rebuilds).
- `cloud-slab.test.ts` also: the soft light in the march (bright at a low sun, of
  one order with the flat top's at noon, the opacity untouched, shaded by a
  higher neighbour, its number of reads), its uniform and its GLSL.
- `cloud-slab.test.ts` also: the forward glow in the march (nothing when
  off; E·phase·τe^(-τ)·weight toward the sun through a thin column, from
  the column's own depth; far weaker away from the sun; nothing through a
  cloud that exits early) and its GLSL after the loop (mutant checked: the
  fade removed fails the early-exit case).
- `cloud-slab.test.ts` also: flat rays, on numbers: neighbouring pixels at the
  shader's own shift (read from its text) differ no more than those of 32
  steps, the rows show no terraces, and the added steps bring the edges
  nearer to the fine march.
- `cloud-slab.property.test.ts`: every point the interval allows lies in
  the slab and in the far fade, for any camera and direction; the nodes
  tile any interval for any jitter, share and step count, and are never more
  than the shader's loop visits.
- `cloud-slab.test.ts` also covers the shader's text (the shared chunks,
  every constant, explicit-level reads and no LUT reads inside the loop,
  the ray from `gl_FragCoord`, the node loop, the secant step and the
  in-segment light pinned, the placement of the interior nodes and the step count), the
  prism's outward faces, the material, the camera hook's uniforms and
  order, and the step-count setter; `sky-atmosphere.test.ts` the mode
  wiring; `atmosphere-glsl.test.ts` `atmCloudNoiseLod`; the look-dev
  smoke that the shader compiles and covers the city from above.
- Mutants checked: midpoint sampling for every ray fails the exact-integral
  and vertical-opacity tests; the sun measured from the base fails the
  light test; a point-sampled reach, the reach's ends swapped, the small-x
  guard removed, quadratic spacing from above, a hard spacing switch, nodes
  at the step bounds and the old per-step column read each fail (TS twin),
  and the same four in the GLSL fail its pinned loop. Surviving by design:
  the thickness clamped BEFORE interpolating (measured within ±7 %, a
  legitimate alternative).

## Import path

`gps-plus-slam-app-framework/visualization/atmosphere/cloud-slab`, a built subpath of the published package
(a tsdown entry since 2026-10-28): the globe lab loads it by page path, and
the typed Globe package will import it through the package. The guard
`tests/repo-config/framework-deep-imports-are-built.test.js` keeps it an entry.
