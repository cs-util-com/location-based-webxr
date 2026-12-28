# figure-poses.ts

## Purpose

What a figure does: for each movement the skeletons it goes through, in one table.

## Public API

- `POSES`: walking, talking, looking around and nodding, turning around, raising an arm, stepping, hurt and pointing. `PoseId` names one.
- `Pose`, `PoseKey`, `ArmKey`, `LegKey`: how a line of the table is written.

## Invariants & assumptions

- An arm either points somewhere (`to`: 0 down, 90 out to its own side, 180 up) or swings from how it is drawn (`swing`). Legs swing.
- `free` is the arm that can be raised farther and holds nothing. All is written as if that were the right one; with the left one the movement is the other way round.
- The keys are in the order of `at`; after the last one comes the first.
- The angles are what a movement aims at. How far a figure goes is decided in `figure-player.ts`.

## Tests

Every movement on every figure in `figure-player.property.test.ts`. How they look was judged by eye.
