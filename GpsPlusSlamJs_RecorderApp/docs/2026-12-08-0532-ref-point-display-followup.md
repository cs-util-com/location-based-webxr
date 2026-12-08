# Reference point display - followup

Status: open. Filed 2026-12-08.

Three points left open when the reference points started to follow the
alignment and the revisit drift correction (`src/state/ref-point-display.ts`).

## The fused snapshot is taken after the name picker

`handleMarkRefPoint` reads the AR pose, its time (`capturedAt`) and its
odometry frame before the name picker is awaited, but computes the fused
snapshot (`gpsPoint`, the alignment times the pose) after the picker closes.
The alignment can change while the user types the name, so the snapshot can
belong to a later alignment than the pose. The display place does not use
the snapshot for a live mark in the current frame, but it is what a mark
from an earlier frame, the scenario sidecar and the recording show.

What closes it: the snapshot is computed with the pose read (or the
difference is shown to be below what the alignment changes in a few
seconds), with a test that changes the alignment inside the picker.

## Redraw cost with hundreds of points

Every change of the alignment, of the stored revisit correction or of the
entries gives a new display array, and the three views (the AR spheres, the
live map, the summary map) then redraw every point. That is cheap at the
tens of points a session marks today. At hundreds of points the live map
redraw on each alignment solve may show in the frame time.

What closes it: a measurement at a few hundred points (the live map redraw
per alignment change), and either a note that it fits the frame budget or a
change that redraws only the points that moved.

## The add action's payload type

`addRefPointEntry` takes a `RefPointEntry` with an optional
`frameMovesSincePose`, and the reducer stamps `frame` itself. The stored
type so carries a field that is never stored, and a caller can pass a
`frame` the reducer overwrites.

What closes it: a separate payload type,
`Omit<RefPointEntry, 'frame'> & { frameMovesSincePose?: number }`, with
`frameMovesSincePose` taken off `RefPointEntry`.
