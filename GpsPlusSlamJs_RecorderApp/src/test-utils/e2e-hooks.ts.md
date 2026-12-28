# e2e-hooks.ts

## Purpose

The Playwright `window.testHooks` surface plus the map-browser fixture builders, kept separate from `main.ts` so the production entry file carries no fixture scaffolding. Playwright tests call real app functions through these hooks instead of simulating DOM changes.

## Public API

- `installE2eTestHooks(deps: E2eHookDeps): void` - assigns `window.testHooks` as ONE object literal. `deps.ensureMapBrowserRoot` is injected from `main.ts` and implemented in [ui/map-browser-launcher.ts](../ui/map-browser-launcher.ts.md) (the same full-bleed root container the real replay path uses). `deps.getStore` gives the hooks main.ts's one live store; `deps.muteLiveWrites` mutes that store's writes for good ([storage/mutable-storage-backend.ts](../storage/mutable-storage-backend.ts.md)).
- `startRecordingWithoutAr` / `stopRecordingWithoutAr` hooks: Playwright has no WebXR session, so the first records on the app's one store: it mutes the store's writes (there is no recording folder, and a failed write would show in the summary), resets the store as a real start does, dispatches the real `startSession`, puts it on the recording screen (as a real start does, so the unfinished-zips sheet does not take it for the setup screen) and shows the RECORDING controls; every HUD tap after that runs the real handler against the real store. The second dispatches `endSession`, moves to the summary screen and shows the summary built by the real `buildSessionSummary` from the store's slices, with the AR-only inputs (GPS, odometry, images, zip) empty and the given stop-summary `errors` (none by default). Its end time is `Math.max(Date.now(), startTime)`, so a wall clock stepped backwards never gives a negative duration. Used by `session-packaging.spec.js`.
- `packageRecordingWithoutAr` / `finishPackagingWithoutAr` hooks: the first runs the real `runPackagingJob` against the current store (its `dispatch` and `getState`) with a stand-in zip build that reports 1 of 3 files and then waits; the second settles it (`true` gives a zip, `false` fails with "disk full"). The real `sessionExport` slice and `wireSessionExportView` then draw the summary's Share button and footnote. The pending settle function is a closure local to `installE2eTestHooks` (test scaffolding, not app state). Used by `session-packaging.spec.js`.
- `recordWalkWithoutAr(photos)` hook: a whole recording into the chosen save file through the real handlers (`deps.startRecording`, `captureImage`, `captureDepth`, `stopRecording`): photos with depth along a straight walk, every write into the browser's storage, and the zip into the file. Only the camera and its poses are made up. The spec replaces the save dialog. Used by `photo-positions.spec.js`.

## Invariants & assumptions

- **Key-set contract:** the `window.testHooks` keys are pinned bidirectionally against `REQUIRED_TEST_HOOKS` in `playwright-tests/test-helpers.js`; the coverage-guard spec (`test-hooks-verification.spec.js`) fails within seconds naming any drifted hook. Add/remove keys in BOTH places in the same commit.
- Loaded ONLY via the guarded dynamic import at the bottom of `main.ts` (`import.meta.env.DEV && !VITEST`), so the module never reaches production bundles or the unit-test module graph. Playwright's `waitForTestHooks` polls for the hooks, so the async install is invisible to specs.
- The map-browser fixtures write Playwright-visible state to `window.__mapBrowserPlayed` / `__mapBrowserInstance` / `__mapBrowserBackfillCalls` / `__releaseBackfill` (typed in `src/global.d.ts`).
- `fixtureToRecordingCoverage` fabricates `RecordingCoverage` entries with a dummy `FileSystemFileHandle` — fixture tours are never opened as files.

## Examples

```ts
// main.ts (the only caller):
if (
  import.meta.env.DEV &&
  typeof window !== 'undefined' &&
  !import.meta.env.VITEST
) {
  void import('./test-utils/e2e-hooks').then(({ installE2eTestHooks }) =>
    installE2eTestHooks({ ensureMapBrowserRoot })
  );
}
```

## Tests

- Exercised end-to-end by the whole Playwright suite (every spec goes through `waitForTestHooks`); the hook/key contract is verified by `playwright-tests/test-hooks-verification.spec.js`.
- `e2e-hooks.test.ts`: the no-AR start mutes the writes before it resets the one store and starts a recording on it; the no-AR packaging waits at 1 / 3 files, then becomes ready or fails; the no-AR stop clamps its end time to the start when the clock stepped back, and keeps the real stop time otherwise.
