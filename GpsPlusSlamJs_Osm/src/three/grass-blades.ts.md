# `three/grass-blades.ts`

## Purpose

One patch of grass as an instanced mesh and its material. The vertex shader works out
everything about a blade from the patch's place on the Earth: where its tuft stands, its
height, lean and turn, whether it is a leaf, a stalk with a seed head or a flower, and
how the wind bends it. `grass-field.ts` chooses the patches.

## Public API

- `grassPatchGeometry()`: 16 tufts of 6 blades, 2 triangles a blade
  (`GRASS_PATCH_TRIANGLES` = 192), with no instance yet.
- `grassMaterial(uniforms)`: a `MeshStandardMaterial` with its own hook and program key;
  later patches (the ground's paint noise) chain on to it. At compile, an Error when an
  anchor of three.js is missing.
- `GRASS_ATTRIBUTES`, `GRASS_FIELDS`: the 15 numbers of an instance, in order.
- `GrassUniforms`: the eye, the wind's clock, the dryness and the reach.

## Invariants & assumptions

- **The same blade at every visit:** all chance comes from the patch's corner on the
  cover's lattice, which is fixed to the Earth, never from the scene's origin.
- **No edge:** each blade has its own limit within the last 30 % of its level. Towards
  the reach all blades get shorter and take the colour of the ground.
- None within half a metre of the eye, where one blade would hide the view.
- **A blade is never thinner than about a pixel,** or the far ones would sparkle.
- **Lit as the ground,** by the ground's normal with a slight lean. With the normals of
  its own surface a meadow is a dark rug at a low sun.
- **Kinds:** a lawn is an even pile of 5 cm, a park 7 cm with a few daisies, a meadow
  up to about 60 cm in tufts with stalks and patches of flowers, rough grassland straw
  among the green, open country up to 30 cm. Dryness turns blades to straw and takes the
  flowers away.
- **Passes with a shader of their own draw nothing of it:** `position` is 0 throughout.
  So the grass casts no shadow and takes no part in ambient occlusion.
- No texture, hence none of the 16 texture units.
- Needs WebGL 2 (integer hashes).

## Tests

`grass-blades.test.ts`: the count of triangles, nothing for other shaders, what the
shader reads is given, no sampler. How it looks is checked in pictures only.
