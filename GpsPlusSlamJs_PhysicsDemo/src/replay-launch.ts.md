# replay-launch.ts

## Purpose

Load a recording file and start a desktop replay session via the framework's
`startReplaySession` (Part A). Factored out of `main.ts` as a pure orchestration
around a status sink so the async-feedback contract is unit-testable without a
DOM or WebGL.

## Public API

- **`loadRecordingActions(file): Promise<RecordedAction[]>`** — read a current-era
  recording zip (`file.arrayBuffer()` → `loadActionsFromZip`) and map its entries
  to a bare action list (the shape `startReplaySession` expects). Current-era
  recordings only — no old-era migration (dependency direction, per the design).
- **`loadAndStartReplay(file, container, sink, deps?): Promise<ReplaySessionController | null>`**
  — drive `sink` through **loading → ready/error**, returning the controller (or
  `null` on an empty/failed load). `deps` (`loadActions`, `startSession`) are
  injectable seams so the flow runs without WebGL in tests.
- **`ReplayLaunchSink`** — `onLoading()`, `onReady(controller, actionCount)`,
  `onError(message)`. The in-progress signal always precedes the durable one.
- **`recordingActionTimestamp(action): number | null`** — the pacing time of
  an action of a Recorder recording: a `refPoints/addRefPointEntry`'s
  `payload.timestamp` when it is a positive finite epoch ms (the framework's
  `payloadEpochTimestamp`), every other action by the framework's
  `extractActionTimestamp`. The default `startSession` passes it to
  `startReplaySession` as `timestampOf`.

## Invariants & assumptions

- **Async feedback (repo rule):** `onLoading` fires before any durable state, and
  exactly one of `onReady`/`onError` follows on both success and failure.
- An empty recording is reported via `onError`, not a crash.
- Errors are stringified defensively (`Error.message` or a fallback).
- **Replay pacing matches the Recorder's.** The framework's engine knows no
  app's action names, so this demo names the ref point entry's type as the
  recordings persist it; the Recorder's `recorder-action-timestamp.test.ts`
  pins that type, so a rename there fails a test instead of silently
  dropping the pause around each mark here.

## Tests

- `replay-launch.test.ts` — `loadRecordingActions` maps entries→actions (zip-reader
  mocked); `loadAndStartReplay` drives loading→ready (returns controller, passes
  actions+container to `startSession`), loading→error on a throwing load (no
  session started), and loading→error for an empty recording. Ordering of the
  in-progress vs. durable signal is asserted for both paths. The default
  session is started with `recordingActionTimestamp` (replay-session mocked),
  which reads a mark's time, refuses an unknown one, and hands every other
  action to the framework.
