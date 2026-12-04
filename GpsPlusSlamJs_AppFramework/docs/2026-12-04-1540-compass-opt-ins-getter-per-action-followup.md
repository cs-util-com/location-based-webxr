# Compass opt-ins getter read on most actions - followup

Status: open. Filed 2026-12-04.

`createSlamAppStore` takes a `readCompassOptions` getter so an app that
resets one store between recordings records the settings of each start. The
opt-in listener in `state/slam-app-store-listener.ts` reads it in its
predicate:

- the predicate is `gpsData !== null && gpsData !== lastApplied &&
readOptIns().some(...)`;
- `lastApplied` moves only when the effect runs, so after the first GPS
  update past the apply `gpsData !== lastApplied` holds on every action, and
  the getter (and the opt-in list it builds) runs on each one, poses at 60
  to 90 Hz included;
- in the RecorderApp the getter is `compassStoreOptions(recordingOptions.compassDebug)`,
  which builds a small object each call: cheap, but done for nothing.

Suggested fix: remember the `gpsData` reference the opt-ins were last found
all set against (not only the one they were applied against), so the getter
runs once per new `gpsData`, or memo the opt-in list by the options' values.
A test: count getter calls across a burst of pose actions after the apply.
