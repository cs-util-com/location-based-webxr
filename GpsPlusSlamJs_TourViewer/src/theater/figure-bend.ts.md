# figure-bend.ts

## Purpose

Where every point of a figure's mesh is at one moment, and how far that strains the mesh.

## Public API

- `Moment`: turns of the body, the head and the limbs in radians, lifts in parts of the height. `AT_REST` is as drawn. With a `walk` all but `turn` and `headTurn` come from `figure-walk.ts`, unless the moment `isActed`: then nod, tilt, lean, `rise`, `hop` and `headUp` are those of a recorded head, on top of the walk.
- `bendFigure(skin, moment, out) -> number`: puts x and y of each point into `out`; gives how far the figure was moved to stand on the ground.
- `strainOf(skin, places, isAway?) -> Strain`: the longest and shortest that a length in a triangle became, and whether one lies the other way round. Those beside a held thing are told apart (`beside`), and so are the `seams` of a skin: how much of the figure is folded there, and the longest.
- `isAwayAt(moment)`: it shows its back: what the moment says with `isAway`, or else a head further round than 100 degrees. Nothing throws.

## Invariants & assumptions

- The lowest of the `soles` is on the ground, plus `hop`; in a walk each foot is where its step has it, some nearer and lower in the picture. A shadow can stay on the floor.
- The body turns as in `figure-warp.ts`; a test compares the two. The head is stiffer than there on purpose. On this mesh a hat, a brim and a beard hang on it, and a face that slides within the outline pulled them out of shape. So it goes 0.02 of the height to where it looks, down by a quarter of its height for each radian of a nod, and only a little (0.12) slides within it.
- Measured on a head with a tall hat and a long beard, over all movements and ten headings: the longest and shortest that a length in it becomes are 1.38 and 0.66 (1.84 and 0.27 with the numbers of `figure-warp.ts`). Slides from 0 to 0.34 were tried (under 0.06 nobody sees where the head looks, from 0.2 on the brim pulls again), ways aside from 0.015 to 0.045 (from 0.03 on the neck folds), ways down from 0.1 to 0.4 (at 0.4 the beard is pressed to a third).
- What a hand holds has one stiff movement: the place of the hand and the turn of the lower arm, mirrored as a whole from behind. It is not squashed and nothing in it slides; the distances in it stay the same within 1e-4 of the height.
- `narrow` of a `Moment` is how much of the narrowing of a turned body is shown. The player lowers it for a figure whose stiff things have no room for all of it.
- A tied point of the mesh (`ties` of the skin) is put half way between its two ends, last of all.
- `strainOf` looks at the triangles up to `firm`; those after it show only the soft edge.
- From behind, the same mesh is seen mirrored.
- One call takes about 0.07 ms for 1200 points on a desktop computer. `out` has to have room for two numbers a point.

## Tests

`figure-bend.test.ts`, `figure-stiff.test.ts`, `figure-player.property.test.ts`, `figure-walk.property.test.ts`, `figure-acting.property.test.ts`.
