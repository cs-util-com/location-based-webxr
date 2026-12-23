# `shaders.ts`

**Purpose:** the shaders of the square, as GLSL ES 3.00.

## Public API

- `SCENE_VERTEX`, `SCENE_FRAGMENT`: the picture. `SHADOW_FRAGMENT`: the depth
  pass of a shadow map. `POST_VERTEX`, `POST_FRAGMENT`: blur, smear and the
  phone's edge.

## Invariants & assumptions

- Uniforms: `VP` view, `T`/`Z` place and size of a shape, `S0`/`V0` the shadow
  map of the real square, `S1`/`V1` that of the virtual things, `rect` and `rim`
  the phone's outline, `plain` a flat colour when its alpha is 1.
- Virtual things are discarded outside the phone's outline.
- The alpha of the first pass says how far out of focus a pixel is.
- Plinth and benches appear as soft contact shadows; their places come from
  `world.ts` when the source is put together.

## Example

Used by `renderer.ts` only.

## Tests

None: a source that does not compile makes `createRenderer` reject, and the page
then shows its stills.
