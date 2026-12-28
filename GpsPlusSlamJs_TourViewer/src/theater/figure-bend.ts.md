# figure-bend.ts

## Purpose

Where every point of a figure's mesh is at one moment, and how far that strains the mesh.

## Public API

- `Moment`: turns of the body, the head and the limbs in radians, lifts in parts of the height. `AT_REST` is as drawn.
- `bendFigure(skin, moment, out) -> number`: puts x and y of each point into `out`; gives how far the figure was moved to stand on the ground.
- `strainOf(skin, places, isAway?) -> Strain`: the longest and shortest that a length in a triangle became, and whether one lies the other way round.
- `isAwayAt(moment)`: it shows its back, further round than 100 degrees. Nothing throws.

## Invariants & assumptions

- The lowest of the `soles` is on the ground, plus `hop`. A shadow can stay on the floor.
- The face and the clothes slide within the outline as in `figure-warp.ts`; the numbers are the same and a test compares the two. The nod is softer than there: a head that ends at its own chin is short, and the mouth would go into the neck.
- From behind, the same mesh is seen mirrored.
- One call takes about 0.07 ms for 1200 points on a desktop computer. `out` has to have room for two numbers a point.

## Tests

`figure-bend.test.ts`, `figure-player.property.test.ts`.
