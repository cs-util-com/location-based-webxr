# `recording/packaging-job.ts`

## Purpose

Runs one background packaging of a finished recording into its zip and
reports it through the store (`state/session-export-slice.ts`): started,
throttled progress, ready with the zip's stats, or failed with the reason.
Stop shows the summary first and starts this job after it.

## Public API

- `runPackagingJob(deps): Promise<boolean>`: `true` when the zip is ready.
  Never rejects.
- `PackagingJobDeps`:
  - `dispatch`, `getState`: the store's. After `packagingStarted` the
    job reads the slice back; when the reducer refused the start (another
    job running or ready, or another session) it returns `false` without
    building or calling either callback.
  - `sessionName`, `zipFilename`: the recording and the name its zip gets.
  - `build(onProgress)`: builds the zip (the external file or an OPFS
    export); returns `{ blob, fileCount }`.
  - `keepBlob(sessionName, blob)`: keeps the Blob, tagged with its
    session, outside the store.
  - `takeQrAnchors()`: the QR verdicts the build produced, shown when ready.
  - `onReady()`, `onFailed(message)`: side effects of the two outcomes
    (release the recording when the zip went to a save file; show the
    error).
  - `now?`, `progressIntervalMs?`: the clock and the throttle, for tests.
- The progress throttle is the shared `throttleProgress` (`progress-throttle.ts`, 200 ms by default), the same one the setup screen's recovery uses.

## Invariants and defensive measures

- Never rejects, even when a callback throws: the call site is
  fire-and-forget, and an unhandled rejection would be a silent failure.
- A build that resolves without a Blob counts as a failure, so Share is never
  enabled on nothing.
- Progress dispatches are throttled; the last file is always reported, so
  the label reaches "N / N".
- A retry is the same call again; the slice accepts `packagingStarted` from
  `failed` and resets the counts.

## Example

```ts
void runPackagingJob({
  dispatch: store.dispatch,
  getState: store.getState,
  sessionName,
  zipFilename,
  build: (onProgress) =>
    exportScenarioSessionAsZip(scenario, sessionName, { onProgress }),
  keepBlob: (name, blob) => (runtime.keptZip = { sessionName: name, blob }),
  takeQrAnchors: () => [],
  onReady: () => {},
  onFailed: (msg) => showToast(msg, { severity: 'error' }),
});
```

## Tests

`packaging-job.test.ts`, on a real `configureStore`: success path, failure
path, a result without a Blob, a throwing callback, the progress throttle
with its last report, and a retry after a failure.
