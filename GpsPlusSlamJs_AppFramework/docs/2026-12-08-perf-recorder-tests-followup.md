# Follow-up: migrate OsmDemo perf-recorder unit and property tests into AppFramework

## Context

`GpsPlusSlamJs_AppFramework/src/utils/perf-recorder.ts` holds the shared frame-time recorder and report builder moved out of OsmDemo, with focused unit tests in `perf-recorder.test.ts`. The broader unit and property suites (`perf-log.test.ts` and `perf-log.property.test.ts`) currently remain in `GpsPlusSlamJs_OsmDemo` and exercise the framework module indirectly through `perf-log.ts`.

## Proposed change

Move the framework-level recorder, ring, percentile, summary, and report-formatting tests into `GpsPlusSlamJs_AppFramework/src/utils/perf-recorder.test.ts` and `perf-recorder.property.test.ts`, leaving OsmDemo's tests focused on `pickQueryKnobs`, OsmDemo's privacy guarantee, and woods-governor replay.
