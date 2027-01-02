# `three/meadow-tufts.ts`

## Purpose

Draws the tufts of `mesh/meadow-tufts.ts` near the camera: large low-poly blades and
flowers that bend in the wind, in two instanced draws.

## Public API

- `new MeadowTuftView(parent)`
  - `show(built, shift?)`: draws `built`, moved into the frame of now; undefined draws none.
  - `follow(camera, isWanted, groundColour, seconds)`: once per frame before the draw.
    `groundColour(value, to)` writes the linear colour of the paint. `seconds` is the wind's
    clock: the same number again and nothing moves.
  - `drawn`: tufts of each form and their triangles. `dispose()`.
- `TUFT_REACH_M` (90), `TUFT_PLAIN_M` (22), `MAX_NEAR_TUFTS` (500), `MAX_PLAIN_TUFTS`
  (2300).

A shader part that three.js renamed throws when the material is compiled.

## Invariants & assumptions

- **At most two draws and 59,000 triangles:** 49 a full tuft, 15 a plain one. Seen in
  parks: 3,000 to 9,000. The closest blocks are drawn first when a limit is reached.
- **No edge where the grass ends.** Each tuft has its own reach, over whose second half it
  sinks and takes the colour of the ground. `tuftReachM` and the shader have one rule.
- **No jump from full to plain:** blades straighten and three of eight vanish before 22 m.
  A flower goes from five petals to two wider ones there.
- **All shapes are one geometry,** bent into its kind by the vertex shader (`SHAPES`).
- **Lit like the ground,** by a normal that points up. The geometry has no normals, so
  three.js shades flat and declares no `vNormal`: the fragment code must not name it.
- `position` is all zero: the ambient occlusion pass, which cannot run the shader, draws
  nothing. Tufts take shadows and cast none.
- Chosen again after 2 m or 5 degrees of camera movement, with room to spare.
- Cannot be picked, and carries `cosmetic`.

Phone unmeasured.

## Tests

`meadow-tufts.test.ts`: both forms and their limits, the picture, the room to spare, no
ground, the shift, the shader, the ground's colour, picks, freed buffers. That the shader
compiles on a card is seen in a browser only.
