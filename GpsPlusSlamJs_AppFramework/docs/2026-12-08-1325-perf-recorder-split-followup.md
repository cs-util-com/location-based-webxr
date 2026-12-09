# Follow-up: split OsmDemo woods fields out of `utils/perf-recorder`

## Context

`GpsPlusSlamJs_AppFramework/src/utils/perf-recorder.ts` holds the shared frame-time recorder and report builder moved out of OsmDemo, and still carries OsmDemo's woods-specific fields directly in its types and report output:

- `now.rung`, `now.setting`, `now.mode`, `now.inventedTrees`
- `settings.governorOn`
- `now.shadows`
- `sunSteps` and the `== Sun steps ==` section

## Progress

- The seam exists: `PerfReportInput.sections` takes caller-supplied sections (lines plus JSON by name); OsmDemo's `forests` block is the first. The fields listed above still live in the framework types.

## Proposed change

Before a second consumer (such as the Tour Viewer globe) uses `utils/perf-recorder.ts`, split the report so that:

- The framework module owns the generic sections: `== Summary ==`, `== Bursts ==`, `== Device ==`, `== Settings ==`, and `== JSON ==` (plus the bounded interval and burst rings).
- App-specific lines and sections (such as OsmDemo's woods share, governor state, invented trees, building shadows, and sun steps) are passed in as extra lines for `== Summary ==` and additional report sections.

## Related note

`GpsPlusSlamJs_TourViewer/src/editor/editor-session.ts` still keeps its own `beforeZip` helper alongside the copy in `GpsPlusSlamJs_AppFramework/src/utils/dated-file-name.ts` (one copy per package is allowed). If a third consumer needs `.zip` stem splitting, promote it as a shared helper.
