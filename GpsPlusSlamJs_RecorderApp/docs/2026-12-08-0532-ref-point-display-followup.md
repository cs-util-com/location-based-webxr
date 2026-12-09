# Reference point display - followup

Status: open. Filed 2026-12-08.

Four points left open when the reference points started to follow the
alignment and the revisit drift correction (`src/state/ref-point-display.ts`).

## The fused snapshot is taken after the name picker

`handleMarkRefPoint` reads the AR pose, its time (`capturedAt`) and its
odometry frame before the name picker is awaited, but computes the fused
snapshot (`gpsPoint`, the alignment times the pose) after the picker closes.
The alignment can change while the user types the name, so the snapshot can
belong to a later alignment than the pose. The snapshot is what the live
views show for a mark until a revisit correction covers its time (the
current alignment would put the old pose off by the drift since the mark),
and what a mark from an earlier frame, the scenario sidecar and the
recording show. So a snapshot taken under a later alignment shows in the
live views too, and the argument for showing it (3 m off against 7 to
17 m) holds only while it is the alignment at the mark times the pose.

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

## Tiles and marks between two segments

A mark whose time lies after a finished segment's last node and before a
longer new segment's start keeps its snapshot: no node corrects the drift
from its time to the new segment's start. The framework registry still
places revisit content in that window by the chained correction
(`inForce.at` falls back to the finished segments below the open segment's
start), so a tile and a mark made at the same moment there can disagree in
one scene.

What closes it: a decision on which rule the window follows, the registry's
chain or the uncovered snapshot, applied to both, with a test that places a
tile and a mark at the same time in that window.
