# cloud-shadow.ts

## Purpose

Cloud shadows on three.js's own lit materials: the direct
light of every directional light is dimmed by the cloud column its ray
crosses on the way to the fragment ([`cloud-column.ts.md`](cloud-column.ts.md)),
one noise read (two texture reads) per light and pixel, no shadow map. The
shadows drift with the clouds and fall where the sky draws them.

## Public API

- `new CloudShadow()`: owns its uniforms (`uniforms`): `atmShadowCloudOn`
  (1), `atmShadowCloudTexture` (null until a sync), `atmShadowCloudThreshold`
  (2, no cloud, until a sync), `atmShadowCloudOffset`.
- `sync(source)`: takes an atmosphere's clouds (`SkyAtmosphere.cloudUniforms`
  satisfies `CloudShadowSource`): the noise texture, the drift offset and the
  far fade as the OBJECTS themselves (the shadows drift with the sky, no
  per-frame call), the threshold, the anchor and the hex switch (`atmCloudHex`;
  absent: off) as copies (call again after a cover, mode or hex change). With
  the switch the shadow's noise hex-tiles its first octave exactly as the sky's,
  with the continuous uv's gradients, and its map threshold comes from the hex
  table (`configureMap` sets both). The live noise: the source's `atmCloudLive`
  switch and `atmCloudLattice` are copied, its `atmCloudLiveBasis` and
  `atmCloudLiveAmp` taken as the OBJECTS (so the shadows follow the anchor, its
  drift and the fine gain with no per-frame call); with the switch the shadow
  reads the live field (`atmCloudLiveGrad`) and its map threshold comes from the
  live table (`configureMap` sets all three). A source without them is the tile.
  The source's `atmCloudRepeat` (how small its clouds are; absent: 1) is copied
  too, so the shadows shrink with the clouds.
- `setEnabled(on)` and `enabled`: a uniform, no recompile.
- `setStrength(0..1)` and `strength`: how much of the shadow falls, 1 (the
  default, the column's own) to 0 (none, and no noise read). A uniform, so a
  caller can fade its shadows per frame. `RangeError` outside 0 to 1.
- `apply(material)`: patches one lit material (Lambert, Phong, Standard,
  Physical, Toon), chaining its `onBeforeCompile` and adding `|cloud-shadow`
  to its program key through the shared `chainShaderPatch`
  (`../../utils/chain-shader-patch.ts`). Idempotent (ownership in a
  WeakMap). `TypeError` for a material without three's light loop; `Error` for one another
  `CloudShadow` owns; `CloudShadowAnchorError` at compile time when three's
  `#include <lights_pars_begin>` or the fragment's main is gone. The main
  is found however an earlier hook spaced it (`void main(` and `) {` on two lines, as
  3d-tiles-renderer's overlay wrapper leaves it): an anchor error thrown
  in the render loop stops three's animation loop for good.
- **A caller's own lit shader** is patched when `userData.cloudShadow` is
  `true` on its `ShaderMaterial`. It includes `lights_pars_begin`, takes each
  directional light through `getDirectionalLightInfo`, and declares and writes
  `varying vec3 vViewPosition` (minus the view space position) inside
  `#ifdef ATM_CLOUD_SHADOW`, which the patch defines in both its stages. Other
  shader materials are left alone.
- `applyToObject(root)`: patches every lit material under `root` not yet
  patched; returns how many.

- **A coverage map, a disc and a lift**, so the volume's shadow falls from the
  clouds the volume draws: `configureMap({ coverage?, disc? })` (the shared
  chunk, [`cloud-coverage.ts.md`](cloud-coverage.ts.md); fixed before the first
  patched material, since it changes the shader text: `Error` after it,
  `RangeError` for a chunk without `atmCloudCoverageAt`), and three uniforms set
  live: `setLiftM(m)` (the layer lifted above its own height),
  `setDiscRadiusM(m)`, `setDiscCentre({ x, z } | null)` (the disc's centre, the
  camera when null) and `setCover(c)` (the global cover the map's is multiplied
  by). The program key gains `-map` and `-disc`.

## Invariants & assumptions

- **No chunk text is copied.** Just before the fragment's `void main() {`
  (after every declaration: three's Lambert, Phong and Toon declare
  `vViewPosition` only after `lights_pars_begin`, where a first cut failed
  to compile) the patch defines
  `atmShadowCloudLightInfo` (three's `getDirectionalLightInfo`, then the
  colour times the column's transmittance toward the light) and
  `#define`s the old name to it, so three's light loop, in any rewrite of
  `lights_fragment_begin` (the look-dev page's ring shadow rewrites it
  globally), calls the wrapper unchanged.
- **Every directional light, along its own direction**: no assumption about
  which light is the sun or how three orders its lights. A light of colour
  0 (the page's ring-shadow carrier) reads no noise; a light at or below
  the horizon is untouched.
- **The world point is `cameraPosition + (-vViewPosition) · R`** (the view
  matrix's rotation transposed): no varying is added.
- **Every branch is uniform per light** (uniforms and the light's own
  values), so the implicit-level texture reads are defined; the mip level
  follows the pixel's footprint at the cloud's crossing (soft far shadows,
  no shimmer).
- **One read per light and pixel**: the column's crossing of the layer's
  middle. A slanted ray crosses neighbouring columns too, so at a low sun
  the shadow is an approximation; clear sky (threshold 2) and the off
  switch skip the reads.
- **Only where the sky draws the clouds** (round-3 review, finding 1): the
  column's optical depth is weighted by the disc's own helper,
  `atmColumnDrawn` ([`cloud-column.ts.md`](cloud-column.ts.md)): the
  sheet's and the slab's far fade on the crossing's horizontal distance
  from the camera, or the dome's horizon fade on the light's slope, times
  the aerial melt. Without it a 5° sun read the column ~22 km out, past the
  21 km far fade, and ×10 deeper for the floored slope: the ground went
  near-black under an empty sky while the disc shone clear. The anchor
  (`atmShadowCloudAnchored`, copied) and the far fade
  (`atmShadowCloudFarFadeM`, shared) come with `sync`; sync again after a
  mode change. The dome is camera-centred at the origin, so its shadows
  sit offset from its drawn clouds by the camera's distance from the
  origin (a few hundred metres on the look-dev page, against 24 km tiles).
- **Apply it before the haze** (which is applied last by its own contract).
  Either order compiles: each patch detects its own text, and the haze
  heals itself back on top.

## Example

```ts
const cloudShadow = new CloudShadow();
cloudShadow.applyToObject(scene); // before haze.applyToObject(scene)
haze.applyToObject(scene);
// after each atmosphere change:
cloudShadow.sync(atmosphere);
```

- **The threshold where the light crosses the layer** (C3): the lifted
  point moved along the light to the layer's middle
  (`atmColumnDistance`), then `atmCloudThresholdAt` there. Without a map
  or a disc it is the sky's threshold, so the default shadow is unchanged
  and the same from every viewpoint; with the disc (the volume's) it
  depends on the camera by design.

## Tests

- `cloud-shadow.test.ts`: three's real standard, physical, Lambert, Phong
  and Toon shaders (the wrapper after the light declarations, the rename
  before the light loop, three's function called by its real name, each
  light's own direction, the world point); the chained hook and the program
  key; the haze chained in either order with each text once; the refusals;
  the missing anchor; a main re-spaced by an earlier hook (the overlay
  wrapper's, a space, a line break), patched once before it;
  `applyToObject`; the shared texture and offset, the
  copied threshold and repeat, one switch for every material; the strength as a uniform
  and its refusals; a caller's own shader patched only when it asks.
- `GpsPlusSlamJs_DesignSystem/3d/sun-clouds.smoke.spec.mjs` (removed; in git history): on the GPU,
  ground under a cloud darker than with the patch off where the CPU twin
  (`cloudColumnTransmittanceToward`) says it is, clear ground unchanged, the
  pattern following the drift, with the ring shadow and the haze; the cost
  as an on/off ratio.

## Import path

`gps-plus-slam-app-framework/visualization/atmosphere/cloud-shadow`, a built subpath of the published package
(a tsdown entry since 2026-10-28): the globe lab loads it by page path, and
the typed Globe package will import it through the package. The guard
`tests/repo-config/framework-deep-imports-are-built.test.js` keeps it an entry.
