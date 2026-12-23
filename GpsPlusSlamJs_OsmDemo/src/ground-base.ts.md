# `ground-base.ts`

## Purpose

The city's ground beside the globe (`?world`, a trial): a patch on the ground's
materials that puts the painted map over the base colour the globe has around
the city, by the weights of [`world-ground.ts`](./world-ground.ts.md). It comes
with the trial's own code; the page without `world` has none of it.

## Public API

- `createGroundBase({ lit, ramp, ground, scene, neutral }) -> GroundBase`:
  patches the lit material and the height ramp's for good.
  - `follow(distanceM | undefined)`: sets the colours before a frame. Undefined
    and any distance up to 1.5 km give the ground back to the city.
  - `setExtent(halfM)`: the ground square's half width.
  - `setCut(cut | undefined)`: the satellite picture and its place; without one
    the neutral stays.
  - `paintBare(material)`: the base alone, for the wall at the ground's edge.
  - `near`: the neutral in linear light.
- `createCutPlacer(groundBase, frame) -> CutPlacer`: `show(cut | undefined)`
  places a satellite picture by its box in degrees; `moveTo(frame)` places the
  held one again when the city's metres count from a new origin.
- `feedGlobeGround(surface, near, distanceM | undefined)`: the same numbers for
  the globe's surface uniforms, or the globe's own picture.

No function throws. A patched material's `onBeforeCompile` does, naming the
chunk (`insertAfterAnchor`), when three.js no longer has one of the four chunks
the patch goes after (`common` and `begin_vertex` in the vertex shader,
`common` and `color_fragment` in the fragment shader).

## Invariants & assumptions

- Call `createGroundBase` before the first land-use tint is applied: the tint's
  removal restores the hook it found.
- **Street level is the city's own.** Everything on the ground is behind
  `baseOn`. The wall at its edge has the bare base at every distance, so the
  mixes go back to the neutral there too.
- With land use on, the paint lies over the base by its edge fade and its
  class: land fades from 3 to 15 km, water later, from 10 to 30 km. Without land use
  (the layer off, or no tint built) the ground is the bare base, which is the
  neutral near the ground.
- The height ramp is unlit, so there the base is multiplied with the light a
  flat, unshadowed ground gets from the scene's lights: its direct children,
  read every frame without a walk through the city. The sky's environment light
  is not in it, so with `ground=cpu-ramp` the square is a little darker than the
  globe and less blue at a low sun (measured at a valley from 15 km: a
  difference of 2.8 at a sun height of 60 degrees, 5.2 at 15). The ramp has no
  soft edge at street level, so its edge fade starts at 0 m, not at 40.
- The framework's ground paint (the mottling) comes after this patch and
  multiplies the base too; its fine octaves leave with the pixel's footprint.
- A texel with an alpha under 0 is unknown: the neutral stays. The shader
  filters the texels itself and leaves those out, since a sampler would mix
  land (1) and unknown (-1) into water (0), a dark seam beside a missing tile.

## Examples

```ts
const base = createGroundBase({ lit, ramp, ground, scene, neutral });
base.follow(camera.position.distanceTo(controls.target));
base.follow(undefined); // the city's own ground again
```

## Tests

- `ground-base.test.ts`: street level with land use on, off, missing and with
  the height ramp; the order with the tint's patch; the water's weight; the same
  base as the globe at 2, 5, 15 and 30 km; the missing picture, and the held one
  after a move of the origin; the wall after a jump to the street; the ramp's
  light, read without a walk through the scene; the patch's code after each
  chunk of three's own standard and basic shaders, and the error for each
  missing one on the lit, the ramp's and the bare material.
- `ground-base-glsl.test.ts`: the shader's own text, run on numbers: the
  bilinear weights with every texel there, with one corner missing and with all
  of them missing.
- How both sides look beside each other needs a browser.

No test data required.
