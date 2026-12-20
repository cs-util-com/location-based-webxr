# `perf-log-panel.ts`

## Purpose

The `?perf=1` perf-log file button under OsmDemo's frame readout. Exports `perf-log.ts`'s report as a dated `.json` file through the framework's `shareOrDownloadBlob` (`gps-plus-slam-app-framework/storage`) and `datedFileName` (`gps-plus-slam-app-framework/utils/dated-file-name`), sharing on a coarse-pointer device with file sharing and downloading otherwise.

## Public API

- `PERF_LOG_LABELS`:
  - `share`: `{ idle: "Share perf log", busy: "Sharing…", done: "Shared" }`
  - `download`: `{ idle: "Download perf log", busy: "Downloading…", done: "Downloaded" }`
  - `notDelivered`: `"Not delivered"`
  - `failed`: `"Perf log failed"`
- `perfLogFileName(now: Date, id: string): string`: returns `YYYY-MM-DD-HHMM-osmdemo-perf-log-<id>.json` using local wall-clock time via `datedFileName(..., 'prefix')`.
- `mountPerfLogPanel(container, report, options?)` returns `{ dispose() }`:
  - `options.shareDeps`: optional `ShareOrDownloadDeps` for `prefersFileShare` and `shareOrDownloadBlob` (defaults to browser APIs).
  - `options.now`: clock for the filename prefix (defaults to `() => new Date()`).
  - `options.id`: short id generator for the filename (defaults to an 8-character random id).
  - Mounts the button (`data-testid="perf-log-export"`) at the pane's top-left under the readout line.

## Invariants & assumptions

- **Capability-driven label:** uses `prefersFileShare(JSON_FILE_TYPE, shareDeps)` so the label ("Share perf log" vs "Download perf log") matches the hand-off mechanism `shareOrDownloadBlob` uses.
- **Async feedback:** busy and disabled while `shareOrDownloadBlob` runs; then "Shared" / "Downloaded" on `delivered: true`, or "Not delivered" on `delivered: false` (dismissed share sheet or save picker, never treated as an error), returning to idle after 2.5 s.
- **Failure path:** if `report()` throws or `shareOrDownloadBlob` rejects, the button re-enables with `"Perf log failed"`, logs a warning (`[PerfLog]`), and displays a `role="alert"` error line (`data-testid="perf-log-error"`). A later export clears the alert.
- `pointerdown`, `pointerup`, and `click` stop at the panel so tapping the button does not pick a building in the 3D pane.
- `dispose()` removes the panel, cancels any pending reset timer, and ignores late promise completions.
- The device facts in the report come from the framework's shared probe, `readBrowserDevice` in `gps-plus-slam-app-framework/utils/perf-device` (called by `building-view.ts`), which the Recorder's diagnostics use too.
- Mounted only with `?perf=1` (`BuildingView`); without the knob nothing here exists.
- **No prototype.** A diagnostic button beside a diagnostic readout, shown only behind a debug knob, styled as that readout is: a control added to an existing panel that follows its pattern, which needs no UX prototype under the workspace's prototype rule.
- **Reuse.** No shared perf or device log exporter exists in either root: QrTrackingDemo's `?qrperf` instrument and the RecorderApp's alignment timing report are each local to their app and measure other things; the shared behaviours here (`shareOrDownloadBlob`, `prefersFileShare`, `JSON_FILE_TYPE`, and `datedFileName`) are the framework's.

## Examples

```ts
const panel = mountPerfLogPanel(container, () => buildPerfReport(input()));
// later
panel.dispose();
```

## Tests

- `perf-log-panel.test.ts` (jsdom): `perfLogFileName` with a fixed clock, button label per capability (`prefersFileShare`), download busy/done/idle states, share busy/done/idle states, dismissed share sheet as "Not delivered" with no alert, download failure and throwing `report()` showing `role="alert"`, clearing an earlier alert on success, pointer event isolation, and `dispose()` timer cleanup.
- `playwright-tests/woods-perf.spec.js`: real button download via `waitForEvent("download")`, filename format, every report section present, and no location.
