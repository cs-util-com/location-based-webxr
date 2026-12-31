# step-skin.ts

## Purpose

The mesh for the drawing of a step, where the legs pass each other.

## Public API

- `createStepSkin(ground, skeleton) -> FigureSkin`: that of `createSkin` with other shares between the legs, and with `seams`. Nothing throws.

## Invariants & assumptions

- What hangs on both legs is pulled from both sides. It goes over to the hips, the more the more it hangs on both.
- `seams` marks the triangles that a limb lies over when it passes: between the legs up to 0.03 above the hip, where an arm touches the body beside the hips, and in the crease of a knee. They may fold a little; `HIDDEN` of `figure-player.ts` says how much. All other triangles never fold.

## Tests

`figure-walk.property.test.ts`: trousers and a skirt.
