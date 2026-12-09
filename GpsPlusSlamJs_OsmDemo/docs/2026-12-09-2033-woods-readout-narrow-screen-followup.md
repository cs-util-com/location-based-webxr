# Follow-up: the `?perf=1` woods readout overflows a narrow phone screen

## Context

OsmDemo's `?perf=1` readout is one line: its text comes from `describeWoodsReadout` (`src/woods-readout.ts`), and its element from `mountPerfReadout` (`src/building-view.ts`), styled `white-space:nowrap`:

- frame time and p95;
- the forest rung, the governor's mode and the rung's setting (`near ... m, far ... %, share ... %`);
- the invented trees drawn, and the last frame's draws and triangles.

With the rung setting added the line runs to about 130 characters, and on a narrow phone in portrait its end is cut off. It was already about 100 characters before the setting was added.

## Decision

Not fixed in the change that added the rung setting:

- the line is a diagnostic readout for testers, not product UI;
- the `?perf=1` perf log carries every field of it, so nothing is lost when the end of the line is hidden.

## Proposed change

Settle the readout's layout with the HUD redesign: wrap it or split it over two lines (frame times; rung and setting), or move the setting into the HUD panel that shows the governor's state.
