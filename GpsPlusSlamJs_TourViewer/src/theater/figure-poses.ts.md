# figure-poses.ts

## Purpose

What a figure does: for each movement the skeletons it goes through, in one table.

## Public API

- `POSES`: walking, talking, looking around and nodding, turning around, raising an arm, stepping, hurt, pointing, strike, cast and guard. `PoseId` names one.
- `Pose`, `PoseKey`, `ArmKey`, `LegKey`: how a line of the table is written.

- `ACTS`, `ActId`: the last three, for which a sheet of 16 has a drawing.

## Invariants & assumptions

- An arm either points somewhere (`to`: 0 down, 90 out to its own side, 180 up) or swings from how it is drawn (`swing`). Legs swing. The walk has no such keys: `figure-walk.ts` makes it from the feet (`isWalk`).
- `free` is the arm that can be raised farther and holds nothing. All is written as if that were the right one; with the left one the movement is the other way round.
- `isByHolder`: `free` is then the arm that holds something (`figure-player.ts` says which). The strike is made by it.
- `own`: which drawing of the sheet the movement shows, and from when to when: the strike from where the arm begins to come down, cast and guard while the arms are up.
- The head turns and nods little in the strike. With twice as much turn and nod, a painted figure with large ears followed only 0.21 of the whole movement and its arm hardly moved; with half the turn, or half the nod, or no lean it followed all of it.
- In the strike the lower arm goes past the top (more than 180), since the upper one mostly cannot: the weapon is up anyway. In the guard the lower arms go up outside of the body, not across it: across, a sword points at the ground.
- The keys are in the order of `at`; after the last one comes the first.
- The angles are what a movement aims at. How far a figure goes is decided in `figure-player.ts`.

## Tests

Every movement on every figure in `figure-player.property.test.ts`. How they look was judged by eye.
