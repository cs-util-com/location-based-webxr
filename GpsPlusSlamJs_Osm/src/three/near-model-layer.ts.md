# `near-model-layer.ts`

## Purpose

Draws the copies of small models near the camera (`mesh/near-models.ts`) in a few draw calls.

## Public API

- `createNearModelLayer() -> NearModelLayer`
  - `object`: add it where the city's frame is.
  - `show(models)`: from the next `follow` on; the same again does nothing, undefined draws
    none.
  - `follow(eye, withRoads?) -> boolean`: once per frame before the draw, the eye in the frame
    of `object`. True when the page must draw its shadow maps again.
  - `setGain(gain)`, `drawn` (copies, triangles, draws), `dispose()`.
- `NEAR_MODEL_STEP_M` (6): package-internal.

A shader part that three.js renamed throws when the material is compiled.

## Invariants & assumptions

- **One draw for models of like size:** up to 32, 64, 128... triangles. The vertex shader
  reads the corners from a texture, so a draw holds any number of models. A smaller model's
  spare corners make no triangle; they cost less than twice its own.
- **One vertex texture,** a texel for each corner, and none in the fragment shader. One program for all sizes, and one for
  the shadows; materials are kept over builds.
- **No normals.** The material shades flat, from the slope of each face on the screen. The
  place where a copy looks up its shadow is then not moved along the normal
  (`shadow.normalBias`): three.js does that only for a geometry with normals.
- **Nothing pops.** A copy shrinks into its foot over the last quarter of its reach. Copies
  are chosen again after 6 m, with 6 m to spare.
  - **Not true for a crowd whose reach is drawn in to under about 24 m:** a quarter of that
    is less than the 6 m between two choices, so some of its copies come and go at part of
    their size. A kind that stands that close together needs a higher `most`.
- **A kind over its limit is seen less far:** up to the first copy left out. The other kinds
  keep their reach. Only a crowd that is all within 12 m is cut in view.
- **All round the eye,** also behind it: a turn of the camera chooses nothing and uploads
  nothing.
- **Shadows follow in steps of 24 m,** and at once when the roads are switched or the last
  caster is gone. Distances are measured from the eye, not from the sun.
- Left out of the ambient occlusion pass (`userData.aoNormals`), which cannot run the shader.
- Copies are not picked (`cosmetic`) and nothing moves, so a resting view asks for no frame.
- Colours are raw bytes like those of the roads and lines beside them.
- **Cost on a server CPU,** 10 models in 10 kinds spread over 4 km: a choice takes 0.2 ms
  with 5,000 copies in the city, 0.8 ms with 20,000 and 4 ms with 100,000 (33 bytes a copy),
  in 3 draws. Phone unmeasured.

## Tests

`near-model-layer.test.ts`: draws and runs, the room to spare, crowds, roads, shadows,
freed buffers, bounds, picks, shader parts and flat shading.
`near-model-layer.property.test.ts`: limits for any crowd.
