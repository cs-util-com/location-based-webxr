# recorder-store.ts

## Purpose

Recorder-app composable Redux store. Wraps the framework's
[`createSlamAppStore`](../../../GpsPlusSlamJs_AppFramework/src/state/create-slam-app-store.ts.md)
and supplies the recorder-only slices via `extraReducers`:

- `refPoints` — local [ref-points-slice.ts](ref-points-slice.ts.md).
- `routing` — local [routing-slice.ts](routing-slice.ts.md).
- `scenario` — local [scenario-slice.ts](scenario-slice.ts.md).
- `qrDetected` — framework-owned QR slice, mounted here with a longer
  live-history cap (`RECORDER_QR_MAX_HISTORY`).

Consumers import each symbol from its own source (recording actions from
`gps-plus-slam-app-framework/state/recording-slice`, GPS/QR actions and raw
sensor types from `gps-plus-slam-app-framework/state`, scenario actions from
[scenario-slice.ts](scenario-slice.ts.md), etc.).

All core-library symbols are consumed through `gps-plus-slam-app-framework`
(no direct `gps-plus-slam-js` import). Raw sensor types
(`RawDeviceOrientation` & friends) must be imported from the `/state`
subpath rather than the framework root barrel because the root barrel
exposes a _different_, nullable variant from `sensors/gps.ts` (see
`recorder-store-types.test.ts` for the type-identity rationale).

## Public API

- `createRecorderStore(options?)` — produces a `RecorderStore`.
- `RecorderStore`: `{ getState, dispatch, subscribe, writeFrame, writeSessionMetadata, flushPendingActionWrites, flushPendingFrameWrites }`. `flushPendingFrameWrites()` resolves once no frame write is in flight, including writes started while it waits (Stop drains it before the zip lists the folder).
- `RecorderStoreOptions`: `{ onWriteFailure?, storageBackend?, enableDevChecks?, licenseKey?, readCompassOptions?, enableCompassColdStartOverride?, enableCompassRotationPrior?, enableCompassWebXRConsistency?, enableCompassExperiment?, enableConsensusSolverComparison?, compassVoteWeight?, enableRevisitAlignment? }`, forwarded by name to `createSlamAppStore`. `readCompassOptions` is read each time a recording's compass opt-ins are applied, so a settings change reaches the next recording of the same store.
- `CombinedRootState` — `LibraryRootState` + `recording`, `tracking`,
  `trackingQuality`, `arSpaceCorrection`, `odometryFrame`, `refPoints`, `routing`, `scenario`, `qrDetected`, `sessionExport`, `photoPositions`, `recordingSize`, `unfinishedSheet`, `recordingCounter`, `replayNotes`, `surveyPoints`,
  `measurements`, `measuringMode`.
- `RECORDER_KEEP_ON_RESET`: the slices a `resetSlamAppState` keeps:
  `scenario`, `routing`, `unfinishedSheet`, `qrDetected` (which
  clears its own markers on the reset and keeps its history cap) and
  `recordingCounter` (see [recording-counter.ts](recording-counter.ts.md))
  and `replayNotes` (see [replay-notes-slice.ts](replay-notes-slice.ts.md)).
  `tracking` is not kept: it starts each recording at `initializing`, as a
  new store did, so a tracking loss or origin reset from the last recording
  never makes the next recording's first pose a restart.
- `RECORDER_QR_MAX_HISTORY` — live QR history cap the recorder opts into.
- `RootState`, `AppDispatch` — convenience type aliases.

## Invariants

- One store records every session of a page. Between two recordings the
  recorder dispatches `resetSlamAppState`: every slice outside
  `RECORDER_KEEP_ON_RESET` goes back to its initial state, as in a fresh
  store, and the next session's actions are numbered from 1 again.

- `storageBackend` defaults to `ScenarioWrappingStorageBackend` (OPFS
  wrapped with scenario routing). Tests / replay must pass
  `NullStorageBackend`.
- `licenseKey` defaults to the bundled community key via the framework
  factory; validation always runs and throws on invalid keys.
- `refPoints`/`routing`/`scenario`/`qrDetected` are mounted as
  `extraReducers` — the framework factory has no concept of them.
- `sessionExport` (the stop step and the zip packaging) is NOT persisted: it
  describes this page's work.
- `recordingSize` (the bytes this recording has written, see
  [recording-size-slice.ts](recording-size-slice.ts.md)) is NOT persisted: a
  persisted count would be a file of its own, counted again without end.
- `unfinishedSheet` (the setup screen's sheet of recordings whose zip is
  incomplete) is NOT persisted either: it would write other sessions' names
  into a recording.
- `measurements` (lengths and areas measured while recording, see
  the framework's
  [measurements-slice.ts](../../../GpsPlusSlamJs_AppFramework/src/state/measurements-slice.ts.md)) IS persisted;
  `measuringMode` (what that mode has open on the screen) is not.
- `surveyPoints` (official boundary points around the user, see
  [survey-points-slice.ts](survey-points-slice.ts.md)) is NOT persisted: no
  recording holds one.
- `refPoints/*` and `qrDetected/*` actions are whitelisted for
  persistence via `persistedExtraPrefixes`, derived from the slices' own
  action types (never string literals).
- Older recordings may hold `phaseMarkers/phaseMarked` (a removed annotation
  button). No reducer knows that type, so replaying such a recording through
  this store ignores it; `gpsData/arLoopClosureDetected` from older
  recordings still moves the QR slice's frame epoch. Pinned by the
  "Replaying recordings made with removed recorder features" test.

## Examples

```ts
import { createRecorderStore } from './recorder-store';

const store = createRecorderStore({
  onWriteFailure: (err) => showToast(err.message),
});
store.dispatch(navigateTo('ar'));
```

## Tests

- [recorder-store.test.ts](recorder-store.test.ts) — combined-store
  integration coverage (slices wired, persistence routing, license
  validation). Migrated from the framework's now-removed `store.test.ts`.
- [recorder-store-types.test.ts](recorder-store-types.test.ts) —
  type-identity regression tests asserting the library types the recorder
  imports from `gps-plus-slam-app-framework/state`
  (`RawDeviceOrientation`, `RawGpsPoint`, `RecordGpsEventPayload`)
  keep their library shape after routing through the framework.

- [one-store-recordings.test.ts](one-store-recordings.test.ts): two
  recordings in one store with resets save the same actions as a store per
  recording, swept over three compass settings and two recording scripts.

## Related

- [recording-counter.ts](recording-counter.ts.md): the kept counter the
  views compare to start each recording empty.

- [ref-points-slice.ts](ref-points-slice.ts.md) — local ref-points slice.
- [routing-slice.ts](routing-slice.ts.md) — local routing slice.
- [scenario-slice.ts](scenario-slice.ts.md) — local scenario slice.
