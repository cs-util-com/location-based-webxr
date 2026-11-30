# sun-shadow.ts

## Purpose

The three.js half of the sun shadow (AR sun shadow prototype plan
`GpsPlusSlamJs_Docs/docs/2026-09-23-2343-ar-sun-shadow-prototype-plan.md`,
§3.2, M2). It drives a caller's `DirectionalLight` as the shadow-casting sun.
The shadow map is re-rendered only when the pure rig
([`sun-shadow-rig.ts.md`](sun-shadow-rig.ts.md)) says so. The look-dev page
uses it (M2, the S1 cost and look check); OsmDemo AR comes next (M3).

## Public API

- `enableSunShadows(renderer)`: `shadowMap.enabled`, PCF. Call it BEFORE
  the first frame that uses shadows. Switching mid-session recompiles every
  lit material, which is a visible hitch in AR (exploration §5.3).
- `createSunShadow({ light, mapSize?, distanceM?, thresholds?, lightFollowsSun? })` returns a
  `SunShadow`. It makes `light` a caster with a manual map (`autoUpdate`
  off) of `mapSize`² texels (default 1024). `RangeError` for a map size that
  is not a positive integer.
- `SunShadow`:
  - `update(now: ShadowUpdateState, fit?: SunShadowFit)`: `true` when it
    moved the light to the rig's pose, set the camera bounds and the normal
    bias, and set `shadow.needsUpdate`; `false` otherwise. It keeps the
    last-rendered state itself, as the rig requires. `fit` overrides, for
    this render only, the camera's distance (`distanceM`) and its far plane
    (`farM`, which must exceed the distance); the two-map controller fits
    both per map.
  - `wouldUpdate(now)`: whether `update(now)` would render, without doing
    anything (`false` after dispose).
  - `follow(sunDir)`: places the light as an `update` that renders nothing
    would, and never renders, for a caller that already decided this map
    waits a frame. Returns `false` (and leaves the light alone) before the
    first render or after dispose.
  - `release()`: disposes the map's render target and the VSM blur target
    (`mapPass`), cancels a pending render (`needsUpdate = false`) and
    forgets the last render, so the next `update` renders a fresh map
    (three reallocates it). The light keeps casting: a caller that renders
    while released sets the shadow's intensity to 0 itself.
  - `renders`: how many maps it requested.
  - `dispose()`: restores the light as it was found (see below) and frees
    the map. Idempotent. `update` does nothing after it.

## Invariants & assumptions

- **Cost.** A map render happens only on the rig's triggers: the sun moved
  more than 0.05°, the user left the inner quarter, or the casters changed.
  Every other frame only samples the existing map.
- **Normal bias of about one ground texel** (2R / mapSize), and a depth
  `shadow.bias` of 0: a depth bias is in normalised depth, so it would grow
  with the far plane. `dispose` restores the bias it found.
- **`lightFollowsSun`**: by default the light sits at the last-rendered
  pose between renders. With `lightFollowsSun: true` it sits along the
  CURRENT sun at the last distance from the last centre, so the lighting
  follows a sun that moved less than the render threshold; the shadow
  matrix still updates only when the map renders.
- **A pending render takes the newest sun as its baseline**: with
  `lightFollowsSun`, a render requested but not yet drawn by three is drawn
  with the light's pose at draw time, so each `update` or `follow` that
  moves the light before the draw also moves the remembered sun. The next
  decision then compares against what is really in the map.
- **Bounds are metres.** The light's parent must carry no scale, and its
  target must be in the scene graph, or three will not update its matrix.
- **The caller owns** which objects cast and receive, and the elevation
  floor. It checks `sunShadowActive` before calling `update`, because the
  pose throws for a sun at or below the horizon.
- **Every `update` call puts the light back at the last-rendered pose**,
  or with `lightFollowsSun` at the last-rendered centre and distance but
  along the CURRENT sun. three builds the shadow camera from the light's
  position WHEN the map renders, which may be frames after `update`; the
  look-dev page re-aims the light at 1 km in every look change, and a
  pending render once came out empty from there. So a caller may move the
  light between calls, but must call `update` after doing so.
- **`dispose` restores the light as it was found at `createSunShadow`**:
  cast flag, manual-map flags, normal bias, map size, position, target and
  camera bounds (M3 hands over the scene's fixed light). A caller that aims
  the light itself must re-aim it after `dispose` (the look-dev page does).
- **The stored state is a copy**, so a caller may reuse scratch arrays.
- **A stale map is dropped at create**: three reallocates a map only when
  there is none, so an old one would keep its size.

## Example

```ts
enableSunShadows(renderer); // once, before the first frame
const shadow = createSunShadow({ light: sun, mapSize: 2048 });
if (sunShadowActive(elevationDeg)) {
  shadow.update({
    sunDir,
    centre,
    halfWidthM: 25,
    casterGeneration: 'city',
    casterOffsetM: 0,
  });
}
```

## Tests

`sun-shadow.test.ts` (no GPU) covers:

- the caster setup and the map size refusals;
- one render for the first state, none for the same state, one after a sun
  step;
- the light and camera at the rig's pose, and the bias;
- the restore on dispose, and no updates after it;
- the cached map: bias 0 and its restore, the per-call distance and far
  plane, `lightFollowsSun` against the fixed pose, `wouldUpdate` and
  `release` (the blur target and the cancelled pending render);
- `follow`: no render, the light along the sun, `false` before the first
  render; the pending-render baseline;
- `enableSunShadows`.

The look-dev smoke (`GpsPlusSlamJs_DesignSystem/3d/lookdev.smoke.spec.mjs` (removed; in git history))
is the GPU check at noon, hazy and golden: the ground behind the tallest
building gets darker; a diffuse sunlit roof and sunlit ground do not, and
an acne bias (0.1) visibly darkens the roof; the manual flags are back
after a render; a change that leaves the sun alone renders no map and adds
no draws (77), a sun move adds one map (126 draws); off and on again works;
a pending render survives another change in the same task.
