# `ground-base.ts`

## Purpose

The city's ground beside the globe: a patch on the ground's
materials that puts the painted map over the base colour the globe has around
the city, by the weights of [`world-ground.ts`](./world-ground.ts.md). A page
without the globe never makes it.

## Public API

- `createGroundBase({ lit, ramp, ground, scene, neutral, water, skyLight? }) -> GroundBase`:
  patches the lit material and the height ramp's for good.
  - `follow(distanceM | undefined)`: sets the colours before a frame. Undefined
    and any distance up to 1.5 km give the ground back to the city.
  - `setExtent(halfM)`: the ground square's half width.
  - `setHeights({ heights, datum, extentM, centre })`: the ground's heights (m), the
    one its y = 0 stands for and the ground's middle in degrees, for the water
    outside the painted map. Call it again for a new field. Before the first call
    the flat ground is water only near the picture's.
  - `setCut(cut | undefined)`: the satellite picture and its place; without one
    the neutral stays.
  - `paintBare(material)`: the base alone, for the wall at the ground's edge.
    Its geometry needs the attribute `groundTop`: the height of the wall's upper
    edge, by which its water is found.
  - `paintCity(city)`: lets every new material under `city` go over into the
    base with the painted map. Call it before every frame and before the haze
    patches the materials; one that is known costs a set lookup. A see-through
    material with `userData[LEAVES_BY_STRENGTH] = true` leaves by its alpha in
    place of its colour, by the same share: the areas, which are drawn in their
    hue at full strength.
  - `matchGlobe(light)`: takes the light the globe gives level ground there, in
    the city's exposure, and sets `gain` to its ratio to the city's own, less
    what the city's side is lit up by itself.
  - `litNeutral(into)`: the neutral as level ground shows it in the light of
    now, linear; the page's first picture has that land.
  - `near`: the neutral in linear light; `sea`: the painted water; `gain`: that ratio, per channel;
    `lift`: what is over it, on the city's side, for a later patch with a colour of its own.
  - `options.noon?`: the noon look (`noon-look.ts`), which changes the colour of
    the lit ground and the houses after this patch. Those get the plain neutral;
    `near`, `litNeutral`, the wall and the height ramp get it as the look shows
    it, so both sides of the edge agree. `follow` tells it how far the painted
    map has left.
- `createCutPlacer(groundBase, frame) -> CutPlacer`: `show(cut | undefined)`
  places a satellite picture by its box in degrees; `moveTo(frame)` places the
  held one again when the city's metres count from a new origin.
- `feedGlobeGround(surface, { near, sea, gain }, distanceM | undefined)`: the same numbers for
  the globe's surface uniforms, or the globe's own picture.
- `flatGroundLight(scene, sky | undefined, into)`: overwrites `into` with the light a
  flat, unshadowed, matte ground gives back per unit colour. It reads the scene's
  direct children only: a light deeper in the scene does not count.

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
  weight; water has a narrower edge than land. Without land use
  (the layer off, or no tint built) the ground is the bare base, which is the
  neutral near the ground.
- **The painted water beyond the waves mirrors the sky** (`ATM_HAZE_WATER` of the haze,
  `groundFarWater` of the tint), as the waves in front of it do. Without it a low sun
  leaves a dark strip before the horizon. Only while the exact water is drawn, and only
  the painted map's water: what the heights and the globe draw farther out does not.
- **Outside the painted map the heights draw the water** (`groundWater` in the
  framework), as on the globe, in the painted water's colour. The painted map
  only adds water: where its data has not loaded it says land.
- The rim of a ground with its outer part is drawn lowered by the Earth's curve
  ([`rim-blend.ts`](./worker/rim-blend.ts.md)), so that is added back before a
  height is compared with the sea's. If the rim's heights did not load, the
  rim counts 2 to 5 m too high and may show a river as land.
- The height ramp is unlit, so there the base is multiplied with the light a
  flat, unshadowed ground gets from the scene's lights: its direct children,
  read every frame without a walk through the city, and `skyLight`, the light
  that comes through the scene's environment. The ramp has no
  soft edge at street level, so its edge fade starts at 0 m, not at 40.
- **The gain is measured, not fixed.** The city's light follows the time of day
  with its exposure and its sky's colour; the globe's sun is white and as
  strong all day. So no fixed factor fits every hour. The globe divides its land by the
  gain, so it takes the city's light; from 60 to 600 km both leave it.
- **At a low sun the city is lit up from afar.** The ratio is then 40 to 90. Cut
  at 20, as it was, the city lay on brighter land as a nearly black square. What is
  over 20 now lights the city's side (`baseLift`: ground, wall and houses),
  coming in from 2 to 8 km; the globe divides by the rest. Gain times lift is
  always the whole ratio, so there is one colour on both sides.
- A house takes the base of the ground under it, for instances each its own.
  Materials without fog, with a shader of their own, and sprites stay as they
  are, as with the haze.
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
  the height ramp; the order with the tint's patch; the water's narrow edge; the gain from the two
  sides' light; the houses' patch, once per material and per instance; an area's strength; the same
  base as the globe at 2, 5, 15 and 30 km; the missing picture, and the held one
  after a move of the origin; the wall after a jump to the street; the lit neutral; the ramp's
  light, read without a walk through the scene; the patch's code after each
  chunk of three's own standard and basic shaders, and the error for each
  missing one on the lit, the ramp's and the bare material.
- `ground-base-glsl.test.ts`: the shader's own text, run on numbers: the
  bilinear weights with every texel there, with one corner missing and with all
  of them missing; the picture in the map's colours; the water by height, mask and
  painted map, and the height at the lowered rim.
- How both sides look beside each other needs a browser.

No test data required.
