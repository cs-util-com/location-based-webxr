# Replay pacing readers: one reader per recording format - followup

Status: open. Filed 2026-12-04 with the change that took the RecorderApp's
`refPoints/addRefPointEntry` out of the framework's replay engine and gave
`ReplayEngine` and `startReplaySession` a `timestampOf` option. Both items
are improvements, not defects, so they were not folded into that change.

## 1. Two copies of the Recorder recording's pacing reader

- The RecorderApp's `recorderActionTimestamp`
  (`GpsPlusSlamJs_RecorderApp/src/replay/recorder-action-timestamp.ts`) and
  the PhysicsDemo's `recordingActionTimestamp`
  (`GpsPlusSlamJs_PhysicsDemo/src/replay-launch.ts`) are the same function:
  the ref point entry is paced by `payloadEpochTimestamp`, every other action
  by `extractActionTimestamp`.
  - The PhysicsDemo replays RecorderApp recordings, so it needs the same
    pacing, and the package boundaries keep it from importing the RecorderApp.
  - A RecorderApp test pins the action type string the PhysicsDemo names.
    It does not pin the behaviour. If a recording gains a second timed app
    action, or the ref point entry's time moves to another payload field,
    the RecorderApp's reader changes and the PhysicsDemo's copy silently
    keeps the old pacing.
- Ways out:
  - a reader for the Recorder recording format in a package that both apps
    may import, without the framework's replay engine knowing app action
    names (for example next to the recording loaders, beside the migration
    that already knows the ref point entry);
  - or a shared list of fixture actions with expected times that both apps'
    tests run their reader over, so a branch added to one reader and not the
    other fails a test.
- Why it needs a decision first: where the Recorder recording format lives
  as a library concern is open, and the first option moves app knowledge back
  toward the framework, which is what the change above removed.

## 2. `gpsData/markReferencePoint` re-reads the GPS event time by hand

- In `extractActionTimestamp` (`src/state/replay-engine.ts`), the
  `gpsData/markReferencePoint` case falls back from `payload.timestamp` to
  `rawGpsPoint.timestamp` and then `gpsPoint.timestamp` in ten lines that
  repeat `gpsEventTimestamp` in the same file, rule for rule.
- Suggested fix: after the `payload.timestamp` check, return
  `gpsEventTimestamp(payload)`. First check that the `extractActionTimestamp`
  tests cover both fallbacks for this action, and add the missing case if
  not; they should then pass unchanged.
