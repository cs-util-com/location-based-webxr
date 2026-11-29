# Session Summary Panel

## Purpose

Displays recording statistics, error logs, and validation data after a recording session ends. This implements a **TERMINAL state** per the Application State Machine - users cannot restart from this panel; they must reload the page for a new recording.

This component addresses user feedback Issues #3 and #4:

- **Issue #3**: Recording restart was broken/confusing → Solution: Make SUMMARY terminal, no restart button
- **Issue #4**: Missing summary/report screen after stop → Solution: Show comprehensive session stats

## Public API

### Types

```typescript
interface SessionSummaryCallbacks {
  onNewRecording: () => void; // Called when user clicks "New Recording" - should reload page
  onViewLogs?: () => void; // Called when user clicks "View Logs" (optional)
  getLogText?: () => string; // The text Copy Log copies (optional; without it the button stays unwired)
  onSharePressed?: () => void; // The zip button: share when ready, retry when failed
}

interface SessionSummaryData {
  duration: { startTime: number; endTime: number };
  gpsEventCount: number;
  refPointCount: number;
  imageCount: number;
  depthSampleCount: number;
  errors: string[];
  firstGps: GpsCoord | null; // from types/geo-types
  lastGps: GpsCoord | null; // from types/geo-types
  totalDistanceMeters: number;
  failedWriteCount?: number;
  rawGpsPath?: GpsCoord[]; // from types/geo-types
  fusedPath?: GpsCoord[]; // from types/geo-types
  referencePointsForMap?: RefPointMarkerInput[]; // from ./draw-ref-point-markers; carries timestamp for prior/current classification
  alignmentSnapshotPath?: GpsCoord[]; // Red dot positions from alignment snapshots
}
```

### Functions

| Function                          | Description                                                                                                                                                                                                                                                   |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `initSessionSummary(callbacks)`   | Initialize the panel and wire up button handlers. Must be called once at startup. Throws if required DOM elements are missing.                                                                                                                                |
| `showSessionSummary(data)`        | Display the summary panel with the provided data. Throws if `initSessionSummary` was not called.                                                                                                                                                              |
| `hideSessionSummary()`            | Hide the summary panel and destroy the Leaflet map instance if active (Bug 11 fix). Safe to call before init (no-op).                                                                                                                                         |
| `renderSessionExport(view)`       | Draw the zip state from the store-derived view (`session-export-view.ts`): the zip tiles, the Share / busy / Retry button, the footnote, and New Recording disabled while packaging. A no-op before init.                                                     |
| `shareSessionZip(blob, filename)` | Share (or download) a finished zip via the framework's `shareOrDownloadBlob`. Resolves `true` when the file left the page, `false` otherwise. Never rejects: a failure is logged and shown as an error toast (visible over the summary and the setup screen). |
| `formatFileSize(bytes)`           | Re-exported from `utils/format-file-size`. Converts byte count to human-readable string.                                                                                                                                                                      |

## Invariants & Assumptions

1. **TERMINAL STATE**: Once the summary is shown, the recording session is ended. No state exists to restart from.
2. **DOM DEPENDENCY**: Requires specific HTML elements in `index.html` (see below).
3. **Fail-fast**: Throws immediately if required DOM elements are missing during init.
4. **Data immutability**: The `SessionSummaryData` passed to `showSessionSummary` is not stored; UI is populated immediately.
5. **Copy Log**: `#btn-copy-log` copies `getLogText()` through `copy-log-button.ts` (busy label, then Copied or Copy failed, plus a toast). A refused clipboard shows the text pre-selected in `#summary-log-fallback`. Leaving the summary (`hideSessionSummary`) resets the button and removes that box; a second `initSessionSummary` disposes the old wiring first.
6. **Map cleanup on hide**: `hideSessionSummary()` destroys `currentMapInstance` immediately to free Leaflet resources and avoid stale map state after soft reset.

### Required HTML Elements

```html
<div id="session-summary-panel" class="hidden">
  <div id="summary-duration"></div>
  <div id="summary-gps-count"></div>
  <div id="summary-ref-points"></div>
  <div id="summary-images"></div>
  <div id="summary-depth-samples"></div>
  <div id="summary-failed-writes"></div>
  <div id="summary-errors"></div>
  <div id="summary-first-gps"></div>
  <div id="summary-last-gps"></div>
  <div id="summary-distance"></div>
  <div id="summary-zip-size"></div>
  <!-- optional, Issue #3 -->
  <div id="summary-zip-files"></div>
  <!-- optional, Issue #3 -->
  <button id="btn-share-session"></button>
  <!-- optional, Issue #2 -->
  <button id="btn-new-recording"></button>
  <p id="summary-footnote"></p>
  <!-- optional: keep-open / stored-on-device / failure note -->
  <button id="btn-view-logs"></button>
  <!-- optional -->
  <button id="btn-copy-log"></button>
  <!-- optional: wired through ./copy-log-button -->
  <div id="summary-log-fallback" class="hidden"></div>
  <!-- optional: the manual-copy box after a refused copy -->
  <div id="summary-map-container"></div>
  <!-- optional -->
</div>
```

## Examples

### Initialization (in main.ts)

```typescript
import { initSessionSummary, showSessionSummary } from './ui/session-summary';

initSessionSummary({
  onNewRecording: () => window.location.reload(),
  onViewLogs: () => console.log('View logs clicked'),
});
```

### Showing Summary After Recording Stops

```typescript
const summaryData: SessionSummaryData = {
  duration: { startTime: sessionStartTime, endTime: Date.now() },
  gpsEventCount: gpsPositions.length,
  refPointCount: refPoints.length,
  imageCount: getImageCaptureFrameCount(),
  depthSampleCount: getDepthSampleCount(),
  errors: ['GPS accuracy degraded at 00:30'],
  firstGps: { lat: 50.0, lng: 8.0 },
  lastGps: { lat: 50.001, lng: 8.001 },
  totalDistanceMeters: 150.5,
};

showSessionSummary(summaryData);
```

## Tests

Unit tests are in `session-summary.test.ts` and cover:

- **Initialization**: Fail-fast when DOM missing, button wiring
- **Display**: All data fields rendered correctly, duration formatting
- **Edge cases**: Empty GPS data, many errors, zero counts
- **Visibility**: Panel shown/hidden correctly
- **Failed writes**: Count display, warning highlighting (Issue #1 Part B)
- **ZIP stats**: Human-readable size, file count, placeholder while packaging (Issue #3)
- **Zip states**: busy and disabled button with New Recording disabled while packaging; Retry with the reason after a failure
- **Share session**: Button visibility, and the hand-off itself. The
  Web-Share-then-download dance is NOT implemented here any more - it is the
  framework's `shareOrDownloadBlob` (`storage/share-or-download.ts`), which
  also owns the `<a download>` fallback this file used to carry a second
  copy of. Its four outcomes are tested there; this file is only the button
  wiring (Issue #2).
- **Copy Log**: a resolved clipboard write shows Copied and the toast; a refused one shows Copy failed, the toast and the manual-copy box, which leaving the summary removes
- **Map cleanup**: Map destroyed immediately on hide, not deferred (Bug 11 regression)
- **formatFileSize**: Re-exported utility sanity tests

Run tests:

```bash
npm run test:unit -- src/ui/session-summary.test.ts
```

## Related Files

- [index.html](../../index.html) - HTML markup for the panel
- [main.ts](../main.ts) - Initialization and `handleStopRecording` integration
- [README.md](../../README.md#session-summary-panel-summary-state) - Spec definition
- [2026-01-25-user-feedback.md](../../../../gps-plus-slam/GpsPlusSlamJs_Docs/docs/2026-01-25-user-feedback.md) - Original user feedback
