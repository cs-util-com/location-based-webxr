# two-map-sun-shadow.ts

## Purpose

The three.js controller of the cached two-map sun shadow over a city. The
sun light carries a NEAR map that follows the orbit target and is fitted to
the camera distance; a second light of zero intensity, added after the sun
under the same parent, carries a FAR map over the whole loaded city. Both
maps render only on the update rule's events, never per frame. The shader
side is [`two-map-shadow.ts`](two-map-shadow.ts.md), the geometry
[`shadow-fit.ts`](shadow-fit.ts.md), the rules
[`two-map-shadow-rig.ts`](two-map-shadow-rig.ts.md); each map is a
[`createSunShadow`](sun-shadow.ts.md).

## Public API

- `createTwoMapSunShadow({ sun, parent, tier, options? })` returns a
  `TwoMapSunShadow`. `RangeError` when `sun` is not a child of `parent`.
- `TwoMapShadowOptions` (all optional): `k`, `halfWidthSteps`, `floorDeg`,
  `fullDeg`, `marginM`, `fadeFraction` (defaults from `SHADOW_FIT`);
  `sunUpdateDeg`, `innerFraction` (defaults from `SUN_SHADOW`); `split`
  (render near and far in alternate frames); `tiers` (default
  `SHADOW_TIERS`).
- `TwoMapShadowInput`: `{ sunDir, target, cameraDistanceM, city,
casterGeneration }`, what the app knows this frame. `city.centre[1]` is
  the lowest receiver ground in the square and `city.maxHeightM` the
  highest caster top above it, terrain included (see `CityBox`).
  `RangeError` for a non-finite direction or target or a non-positive
  camera distance.
- `TwoMapSunShadow`:
  - `update(input)`: sets the shadow strength from the sun's elevation,
    places the sun light along the current sun, requests the renders the
    rule asks for and returns the `MapRenderPlan` (`again` asks the caller
    for one more frame when `split` deferred the far map).
  - `release()`: frees both maps' GPU memory and sets the shadow intensity
    to 0. Released is hands-off: `update` only remembers its input and
    touches neither the light nor a map.
  - `restore()`: re-aims the light along the newest sun, sets its strength
    and requests both maps at once (an `update` with the last input); a
    no-op when not released.
  - `setTier(tier)`: rebuilds the maps for the tier; `off` stops casting
    and removes the far light. A release stays in force.
  - `renders`: map renders requested so far, both maps together.
  - `farLight`: the far light, or `undefined` with one map.
  - `dispose()`: drops the maps and the far light and gives the sun back
    its cast flag and shadow intensity as found, aimed along the newest
    sun; idempotent, and nothing works after it.
- `RangeError` at creation for a sun that is not a child of `parent` or a
  `marginM` that is not > 0; from `update` for a non-finite input, a camera
  distance <= 0 or a sun direction that is not a unit vector (1e-6).

## Invariants & assumptions

- **A casting light always has a map.** WebGL refuses every draw of a lit
  material while a shadow sampler has no depth texture, so below the floor,
  where the rule renders nothing, a light without a map is given three's
  default one (a few metres around the light, nothing in it). `renders` does
  not count it, and the first sun above the floor still renders both maps.
- **Preconditions**: no other shadow-casting directional light comes
  before the sun in the scene (the rewrite takes shadow 0 as the near
  map), and in the `off` tier the controller never writes the sun's cast
  flag, so a caller that set it keeps owning it.

- **When maps render**: a sun step or a caster change renders both; a pan
  past the re-centre threshold (a quarter of R) or a zoom across a half
  width step renders only the near map; an orbit around the same target at
  the same distance renders nothing.
- **The near map** has R = `nearShadowHalfWidth(cameraDistanceM)`, its
  centre snapped to the texel grid, D from `shadowCasterDistance` and its
  far plane from `nearFadeFar`, so the shader's depth fade starts
  `fadeFraction x R` past the centre. **The far map** covers the city's
  square around its centre with the whole square's depth.
- **The `low` tier** is one map: the sun carries the city's bounds and no
  far light exists.
- **The sun is light 0 and shadow 0 in every tier**: the far light is
  added after the sun under the same parent.
- **Below the floor** (2 degrees by default) and below the horizon: the
  shadow intensity is 0, no map renders, the shadow count (three's program
  key) is unchanged, and the sun light still points along the current sun
  from the last centre, so the lighting stays right.
- **Depth bias is 0 on both lights**; the one-texel normal bias in metres
  carries the offset.
- **The far light has no intensity**: it exists only to carry a map.
- **The light always shades from the newest sun**: off, below the floor,
  after `restore`, after `setTier` and after `dispose`, the sun light is
  placed
  along the last input's sun direction (from the last near render's
  centre). Disposing a `createSunShadow` restores the light's
  creation-time pose, so the controller re-aims it right after.
- **A whole-city map re-renders on any move of the city box**: its caster
  key carries the box's centre (the height too), half extent and tallest
  caster on a 1 cm grid, in both the far map and the `low` tier's one map.
  The near map ignores the box (it follows the target).
- **A deferred map does not render**: in a split frame that gives the
  turn to the far map, the near map only follows the sun (`follow`).
- **Split frames alternate**: after a frame deferred the far map, the next
  frame that wants both renders the far map first, so continuous sun steps
  cannot starve it.
- **The texel snap uses world up** for the light's axes: a light whose
  parent is rotated needs its own snap.

## Example

```ts
THREE.ShaderChunk.lights_fragment_begin = withTwoMapShadow(
  THREE.ShaderChunk.lights_fragment_begin
);
const shadow = createTwoMapSunShadow({ sun, parent: scene, tier: 'high' });
// Per frame:
const plan = shadow.update({
  sunDir,
  target,
  cameraDistanceM,
  city,
  casterGeneration,
});
if (plan.again) requestRender();
```

## Tests

- `two-map-sun-shadow.test.ts` (real three, no renderer): one render per
  map for a sun step and none for the same state; split frames; orbit,
  pan, zoom and caster cases; the floor and the horizon; a start below the floor; the light order
  in every tier; bias 0; each shadow camera's projection matrix against
  its bounds; release (hands-off, intensity 0) and restore (re-aim and
  render at once); a tier switched while released; whole-city re-renders
  for a vertical move and a `low` re-anchor; `setTier('off')`; dispose;
  refusals (non-finite input, a non-unit sun, a margin <= 0).
- `two-map-sun-shadow.property.test.ts`: over random event sequences, each
  frame requests exactly the renders the rule names and the total matches;
  over random sun steps (below and above the render threshold), jumps
  across the floor and the horizon and re-anchors, the light points along
  the current sun and its target is the snapped centre of the last near
  render.
