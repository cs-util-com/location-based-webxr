# `three/noon-light.ts`

## Purpose

A calmer light for the high sun. A sun near the top of the sky lights every slope
and wall alike: a low-poly landscape looks flat and its light colours go to white.
Here the light comes from lower than the sun stands, hollows are darker and
ridges lighter, loud greens are calmer, and the light is a little warm against a
cool shade. Sums and two shader patches: no texture, light or pass.

## Public API

- `noonShareAt(elevationRad) -> number`: how much of the look a sun at this height gets,
  0 up to 25 degrees, 1 from 42 on. `RangeError` for a height that is not finite.
- `noonLightDirection(sun, weight) -> Vector3`: the unit vector toward the light for
  a sun in the unit direction `sun` (y up). Same side of the sky; `weight` 0 is the
  true sun. `noonLightDeg(sunDeg)` is the height alone.
- `noonLightStrength(elevationRad, weight)`: the factor on the sun light that gives
  level ground half of what it loses by the flatter light.
- `noonGain(gain, share)`: a noon brightening with 40 % of it gone at share 1.
- `tintNoonLight(sun, shade | undefined, share)`: both colours in place.
- `calmGreen(colour, amount)`: a linear colour in place; the CPU's copy of the shader.
- `createNoonUniforms()`, `patchNoonGround(shader, uniforms)` and
  `patchNoonGreens(shader, uniforms)`: for `onBeforeCompile` of a lit three.js
  material. Chain them so that an earlier hook still runs, and give the program a
  cache key. An Error when three.js has renamed a chunk.
- `GROUND_HOLLOW_ATTRIBUTE`: the vertex attribute `patchNoonGround` reads, from
  `groundHollows` as normalized signed bytes. Without it the ground has no hollows.
- `NOON_LIGHT`: the values.

```ts
const uniforms = createNoonUniforms();
ground.onBeforeCompile = (shader) => patchNoonGround(shader, uniforms);
ground.customProgramCacheKey = () => "my-ground|noon";
uniforms.uNoonCalm.value = NOON_LIGHT.calm * noonShareAt(sunHeight);
```

## Invariants and assumptions

- At share or weight 0 everything is the identity.
- **The light never stands above the sun and never falls while it climbs.** Up to
  30 degrees it is the sun's own; then it nears 42. From 80 degrees on it goes back
  to the sun: in the tropics the sun changes its side within minutes around
  noon, and low light would sweep every shadow round the city.
- **The green's measure is the ratio of the channels**, on square roots (near what
  the eye sees). So the same paint in light and in shade gets the same hue, and
  yellow, grey, blue and red stay as they are.
- The patches go in after `alphatest_fragment`, behind every patch of the colour,
  which sit at `color_fragment`.

## Tests

`noon-light.test.ts`: the low sun untouched, the height at a summer noon, weight 0,
the zenith, the gain, the tint, which hues change, where the patches stand.
`noon-light.property.test.ts`: no jump and no fall as the sun climbs, no swing past the
zenith, the same hue at every brightness.
