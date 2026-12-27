# `ground-paint.ts`

## Purpose

The painted ground: a shader patch for a lit ground material that mottles
its colour with world-anchored, texture-free value noise and can exaggerate
its relief toward the sun, plus the CPU mirror that specifies what the
shader draws. Off by default; a consumer installs it on its ground material
and switches it on.

## Public API

- `installGroundPaint(material, uniforms)`: patches a
  `MeshStandardMaterial` (and `MeshPhysicalMaterial`),
  `MeshLambertMaterial` or `MeshPhongMaterial`. Chains after the earlier
  `onBeforeCompile` and appends `|ground-paint` to the earlier program
  cache key, through the shared `chainShaderPatch` and `insertAfterAnchor`
  (`../utils/chain-shader-patch.ts`). A material without its own key uses
  three's default, the hook's text read at key time, which after the
  install would be the paint's own hook; the patch keeps the earlier hook's
  text, taken at install, so grounds with and without an earlier hook never
  share a program. RangeError for another material or a second install; an
  Error at compile when a three.js anchor is missing.
- Install order: the paint goes after every hook that sets no program cache
  key (a height displacement, a slope treatment). Once the paint has set
  its key, a keyless hook chained on later never reaches the key, so two
  grounds that differ only in that hook would share one program.
- `createGroundPaintUniforms(settings?)` / `configureGroundPaint(uniforms,
settings)`: the uniforms (`uPaint`, `uPaintOffset`, `uPaintAmplitude`,
  `uPaintOctaves`, `uPaintLargeCell`, `uPaintSun`, `uPaintSunDir`) and the
  checked writer. Settings:
  - `on`: boolean.
  - `amplitude`: [0, 0.5], default 0.1.
  - `octaves`: an integer 1 to 3, default 3.
  - `largeCellM`: a power of two in [8, 2048], default 128. The cap is a
    quarter of the 8192 m period: at a cell equal to the period every
    corner wraps to one cell and the heaviest octave becomes one uniform
    shift over the whole map.
  - `sunWeight`: [0, 1], default 0.
  - Every setting is checked before any is written; an unknown key is a
    RangeError.
- `uPaintSunDir` and `uPaintOffset` are written directly: the unit
  direction toward the sun in scene axes, and `plane.offsetFor(origin)`.
- `createGroundPaintPlane(firstFrame)`: the session's noise plane, from the
  local frame of the session's first scene origin (any object with
  `toEnu({lat, lng}) -> {x, y}`, such as the Osm package's ENU frame).
  `offsetFor(origin)` is the origin's position in that frame, reduced into
  [0, 8192) m, with the framework's `positiveMod`.
- `groundPaintFactor(x, z, footprintM, normal, sunDir, state?)`: the
  mirror, the factor the shader multiplies the colour by at scene point
  (x, z). `groundPaintOctaveTerms(px, py, footprintM, settings?)`: its
  per-octave terms on the plane.
- `GROUND_PAINT`, `PAINT_PERIOD_M`: the constants.

## Invariants & assumptions

- The factor is `mottle * relief`:
  - `mottle = 1 + amplitude * sum`, where `sum` adds, per octave in use, the
    renormalised weight (0.5 / 0.3 / 0.2 over cells `largeCellM`, 4 m,
    0.5 m) times the octave fade times the periodic noise. So the mottle
    stays within 1 plus or minus the amplitude.
  - `relief = mix(1, clamp(shade(n) / shade(up), 0, 1.5), sunWeight *
smoothstep(0, sin 10deg, sunDir.y))`, with the soft Lambert
    `shade(n) = max(0, (n.s + 0.25) / 1.25)`. Flat ground gives exactly 1
    at every sun height; with the sun at or below the horizon, exactly 1.
- The noise plane coordinate is `p = (x + offE, -z + offN)` (scene x east,
  z minus north). The noise is periodic in 8192 m, so the reduction of the
  offset has no seam.
- After a re-anchor the plane moves by at most
  `|x2| * |1 - cos(lat1) / cos(lat2)|` (x2: the point's east coordinate in
  the current scene; lat1, lat2: the first and current origins'
  latitudes): about 10 cm at 100 m from a 5 km re-anchor north at 51 degrees.
  North it is the same with the metres per degree of latitude, about 1 mm there.
  Converting each origin with its own frame's cosine instead jumps the
  pattern by hundreds of metres; a property test shows that variant fails.
- The footprint is the larger length of the scene xz's screen derivatives,
  taken before the paint's branch (uniform control flow).
- The vertex patch writes the world normal as `mat3(modelMatrix) *
objectNormal`: right for rotations and uniform scale, not for a
  non-uniform scale. Instancing is not handled.
- With the paint off (`uPaint` 0) the shader draws exactly the unpainted
  colour, and the mirror with `on: false` returns exactly 1.
- The mirror describes what the paint draws: an omitted `on` means on
  there, while the uniforms start off (a new install leaves the ground as
  it was). Pass `on: false` to mirror an unpainted ground.

## Examples

```ts
const uniforms = createGroundPaintUniforms({ on: true });
installGroundPaint(groundMaterial, uniforms);
const plane = createGroundPaintPlane(firstFrame);
// On every re-anchor:
const [e, n] = plane.offsetFor(currentOrigin);
uniforms.uPaintOffset.value.set(e, n);
```

## Tests

- `ground-paint.test.ts`: chaining onto earlier hooks, the program key, the
  anchors in three's standard and Lambert sources, the throw on a missing
  anchor, the refusals, the GLSL constants; uniform defaults and checked
  settings and the large cell's cap; the mirror's fixed points; the
  plane's wrap and refusals.
- `ground-paint.property.test.ts`: the amplitude bound; the per-octave fade;
  the re-anchor property (and its failing per-origin-cosine variant); the
  same ground at an offset and at that offset less a period; the periodic
  twin continuous at its index wrap; the offset range; the sun term (flat
  ground unchanged, weight 0 inert, the cap, the horizon fade).
- GPU: `GpsPlusSlamJs_OsmDemo/playwright-tests/looks-programs.spec.js`
  compiles the patch on a Lambert ground and compares each pixel with the
  mirror across the wrap at three and at two octaves, draws the paint off
  against the plain material (no pixel differs), then the sun term on a
  tilted and a flat plane.
