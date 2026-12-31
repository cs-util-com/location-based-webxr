# step-skin.ts

## Purpose

The mesh for the drawing of a step. There the legs pass each other, and what the figure wears hangs before them and is moved by both.

## Public API

- `createStepSkin(ground, skeleton, clothes) -> FigureSkin`: that of `createSkin` with other shares in what hangs over the legs, with `seams` and with `legLayers`. `clothes` comes from `stepSkeleton`. Nothing throws.

## Invariants & assumptions

- Cloth is all that lies over the place where a leg comes out, and a tip that hangs free between the legs. Trousers are cloth down to where the legs part.
- The cloth takes 0.6 of the movement of the legs, and the hips the rest. From one leg to the other it goes over in 1.7 times the way between them. Its edge is all cloth, and the leg goes over into its own movement within 0.07 of the height below that.
- Both legs lie behind the body, the left one behind the right one, and the cloth before both.
- Lengths are parts of the height. The numbers were tried on trousers, a skirt, a coat, a robe and a painted figure in a ragged skirt, at the wild end, with a limit of 1 % of folds:
  - `follows` 0.6, 0.7 and 0.8: from 0.7 on the walk has to be made calmer (a skirt keeps 0.56 of its movement in place of 0.72), at 0.8 a coat folds 1.5 %.
  - `across` 1.2, 1.7 and 2.2: at 1.2 a robe folds 1 %, over 1.7 little changes.
  - `hem` 0.02 to 0.1: a robe keeps 0.5 of its movement at 0.07 and 0.22 at 0.04. At 0.1 the shins smear.
- Known limit: a leg is painted only below the cloth. When the legs are crossed furthest, the piece just below the edge is stretched sideways, and a tip that hangs between the legs is squeezed there.
- `seams` marks the triangles that a limb lies over when it passes: between the legs up to 0.03 above the hip, where an arm touches the body beside the hips, and in the crease of a knee. They may fold a little; `HIDDEN` of `figure-player.ts` says how much. All other triangles never fold.

## Tests

`step-skin.test.ts`: what lies before what, and how much folds, under clothes of three lengths. `figure-walk.property.test.ts`: trousers and a skirt.
