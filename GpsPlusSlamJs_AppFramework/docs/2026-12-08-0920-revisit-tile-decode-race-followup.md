# Revisit registry and late tile decodes - followup

Status: open. Filed 2026-12-08.

A Recorder frame tile is placed after its texture decodes
(`GpsPlusSlamJs_RecorderApp/src/visualization/frame-tile-visualizer.ts`),
asynchronously, and only then registered with the revisit correction
registry (`src/ar/revisit-correction-registry.ts`) under its capture time.
A freezing frame move (a tracking restart, an AR loop closure; with the
AR-space hook wired, as in the Recorder, a relocalization does not freeze:
the hook moves the content instead) freezes every
registered object. When the move is dispatched before an earlier tile's
decode ends, the late tile registers in the new frame: no correction is in
force, so it keeps its raw pose, and the next correction of the new segment
freezes it there (its time is before the segment start). Had it been
registered in time, the old frame's correction would have placed it first.

Live, a decode takes far less than the time between a capture and the next
frame move, so this is not seen. A desktop replay at a high speed
dispatches actions faster than the decodes end, so a tile captured just
before a frame move can land at its raw pose there.

What closes it: either the registry takes a late object with its capture
time and places it by the correction that was in force for its frame (the
frozen frame's last correction), or the replay holds the frame move until
the pending decodes end; with a test that delays a decode past a
tracking restart in a replay and compares the tile with live.
