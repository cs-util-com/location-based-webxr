# Follow-up: the perf log's ground change names also cover AO switches

## Context

The perf log's `ground` section lists each switch made during the log, so its frame times stay attributable to the setting each frame ran. It began with the ground picker only. Now a switch of the light dialog's ambient occlusion box that flips the pass drawn is listed too, and every entry carries `ao` beside the displacement and appearance.

## What remains

The names still say "ground" only:

- `BuildingView.noteGroundSwitch()` (`building-view.ts`), which `main.ts` calls for a picker switch and for an AO switch;
- `GroundChange`, `noteGroundChange` and `GROUND_CHANGES_KEPT` (`perf-log.ts`).

A reader who meets `noteGroundSwitch()` in the AO subscription of `main.ts` has to read its docstring to learn that it records the AO as well.

## Proposed change

Rename them to say what they record, for example `noteViewSwitch()`, `ViewChange`, `noteViewChange` and `VIEW_CHANGES_KEPT`, in one change with their sidecars and tests. The JSON key `changes` and the report's line text stay as they are, so the format stays 3.
