# figure-walk.ts

## Purpose

A walk on one figure: the feet are put where the ground is, the hips go down until the legs reach them, and the body, the arms and the head follow.

## Public API

- `walkPose(skin, ask) -> WalkPose`: all of it at one second. `ask` has the seed, the direction, the strength, how much is followed of the legs and of all above them, how much each limb takes part, and `feet` when the mesh is that of a drawing in the middle of a step. `strides`, `step` and `isAway` take the place of the clock, of the length of a step and of the side by the heading, for one who goes over the ground.
- `bendWalk(skin, pose, out, acted?)`: the place of each point of the mesh. `acted`: a recorded head and body, in place of what the walk does to a head. Points in the middle of a longer side are left to `figure-bend.ts`.
- `PaintedFoot`, `StepFeet`: how high the ankle of each foot of a step is when it stands flat, and how far it is painted tipped. Nothing throws.

## Invariants & assumptions

- A foot on the ground goes back exactly as fast as the ground, so it moves less than 1 % of the height against it, at every strength.
- Legs keep their length: hip, knee and ankle are a chain in three dimensions, and what comes nearer to the viewer goes down and gets larger. A knee that is painted bent stands out to its side, and all more than that goes to where it walks: both ways stand upright on each other and on the leg.
- Seen from the front, legs that swing in the plane of the picture open and close like scissors. So only 0.35 of the way aside is shown there and the rest of the step goes to the viewer or away.
- In the drawing of a step the foot is turned back by how it is painted, before it is tipped by the walk.
- A longer step stops at a strength of 1.5, all else at 1.35, the swing of the arms at 1.1. In the drawing of a step half a step is at most 0.15 of the height: with more, short legs sink.
- What a figure does not bear makes the walk calmer first, down to a strength of 0.2. Only below that it goes back to how it was drawn.
- In the drawing of a step the hips rise by 0.035 over the leg that stands, since they are painted low.
- A foot goes over into its shin from 0.045 above the ankle to 0.03 below it.
- The arms swing against the legs. One that is seen from the side turns in the plane of the picture.

## Tests

`figure-walk.property.test.ts`: a standing figure, the same with bent knees and steps of plain shapes, strengths 0.2, 1 and 1.8, directions from the front to the side; that a foot does not slide and legs keep their length also for any seed, direction, strength and time. How it looks was judged by eye. With a recorded head: `figure-acting.property.test.ts`.
