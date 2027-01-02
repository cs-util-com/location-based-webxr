# `blend.ts`

## Purpose

Which kind of ground lies where and how two of them meet: the shader of natural
ground around the surfaces in `kinds/`.

## Public API

- `NATURAL_GROUND_VERTEX_DECLARE`, `NATURAL_GROUND_VERTEX`,
  `NATURAL_GROUND_VERTEX_PLACE` - vertex code after `<common>`,
  `<defaultnormal_vertex>` and `<begin_vertex>`. The attribute `groundHollow`
  (-1 to 1) may be missing; WebGL reads 0 then.
- `naturalGroundGlsl(hasShore)` - the uniforms and
  `groundNatural(inout paint, inout land, uv, enu)`. It uses the names of
  `ground-tint.ts` (`groundOrigin`, `groundSize`, `groundFade`).

## How it draws

- **Near by** the nine texels around a place vote for their class with the
  weights of a smooth curve, so a border is a rounded line. The place is moved
  by noise first, by the kind's `raggedM`, so grass wanders and paving does
  not. The second kind is drawn only within the seam (`softM`).
- **Far away**, from 0.7 to 1.7 texels a pixel, the filtered picture of the
  same colours takes over.
- **No tile shows**: five sizes of noise without a common measure, the middle
  one carried by the two wide ones, and each fine one laid in two cuts from
  different corners of the picture, chosen by a slow noise.
- **The choice and the carrying read only the smooth part of the noise.** With
  its detail the outlines of the choice became swirls, like marble.
- Then the land: wear beside paths, pale grass near the tree line, stone above
  it, and rock wherever the slope is steeper than the kind holds soil.
- Past the raster it is open land, so slopes there are rock as well.

## Invariants & assumptions

- Textures: the far picture, the cells, the noise. One more than the painted
  ground of one look, as many as the one of several looks.
- Every sample in a branch has its gradients or its level given.
- Cost a pixel: 7 to 14 samples of the noise and 9 cells within about 200 m.
  Ground in one cut alone is read once, and beds only on slopes.
- Measured with a software renderer at 1100 by 700 pixels, a view filled with
  ground: 1.1 to 1.2 s a frame against 0.6 s painted. A phone is unmeasured.

## Tests

`natural-ground.test.ts`, and the demo's `lit-program-units.test.ts` for the
count of textures. That it compiles is only seen in a browser.
