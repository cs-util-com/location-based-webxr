# Session Summary Panel

## Purpose

Displays the result, the errors, the measurements, the map and all other numbers of a finished recording. The four actions of the page are drawn by [end-page.ts](end-page.ts.md); this module binds the taps of Share and New recording. This implements a **TERMINAL state** per the Application State Machine - users cannot restart from this panel; they must reload the page for a new recording.

## Public API

### Types

```typescript
interface SessionSummaryCallbacks {
  onNewRecording: () => void; // Called when user clicks "New Recording" - should reload page
  onViewLogs?: () => void; // Called when user clicks "View Logs" (optional)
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
  measurements?: readonly MeasurementListItem[]; // drawn by ./summary-measurements; no block without any
  alignmentSnapshotPath?: GpsCoord[]; // Red dot positions from alignment snapshots
}
```

### Functions

| Function                          | Description                                                                                                                                                                                                                                                   |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `initSessionSummary(callbacks)`   | Initialize the panel and wire up button handlers. Must be called once at startup. Throws if required DOM elements are missing.                                                                                                                                |
| `showSessionSummary(data)`        | Display the summary panel with the provided data. Throws if `initSessionSummary` was not called.                                                                                                                                                              |
| `hideSessionSummary()`            | Hide the summary panel and destroy the Leaflet map instance if active. Safe to call before init (no-op).                                                                                                                                                      |
| `renderSessionExport(view)`       | Draw the zip's numbers and the verdicts on printed codes from the store-derived view (`session-export-view.ts`). A no-op before init.                                                                                                                         |
| `shareSessionZip(blob, filename)` | Share (or download) a finished zip via the framework's `shareOrDownloadBlob`. Resolves `true` when the file left the page, `false` otherwise. Never rejects: a failure is logged and shown as an error toast (visible over the summary and the setup screen). |
| `formatFileSize(bytes)`           | Re-exported from `utils/format-file-size`. Converts byte count to human-readable string.                                                                                                                                                                      |

## Invariants & Assumptions

1. **TERMINAL STATE**: Once the summary is shown, the recording session is ended. No state exists to restart from.
2. **DOM DEPENDENCY**: Requires specific HTML elements in `index.html` (see below).
3. **Fail-fast**: Throws immediately if required DOM elements are missing during init.
4. **Data immutability**: The `SessionSummaryData` passed to `showSessionSummary` is not stored; UI is populated immediately.
5. **Map cleanup on hide**: `hideSessionSummary()` destroys `currentMapInstance` immediately to free Leaflet resources and avoid stale map state after soft reset.
6. **Errors are never folded away:** `#summary-errors-block` stands above the map and is there only with an error. Failed writes that no error line names are told there as "N writes failed"; without errors the page says nothing of them.
7. **The details start folded** with each recording, and open when a printed code was declined or has to be scanned again: the person is still on site.

### Required HTML Elements

```html
<div id="session-summary-panel" class="start end-page hidden">
  <dd id="summary-distance"></dd>
  <dd id="summary-duration"></dd>
  <dd id="summary-images"></dd>
  <pre id="summary-errors"></pre>
  <dd id="summary-gps-count"></dd>
  <dd id="summary-ref-points"></dd>
  <dd id="summary-depth-samples"></dd>
  <dd id="summary-first-gps"></dd>
  <dd id="summary-last-gps"></dd>
  <button id="btn-new-recording"></button>
  <!-- optional: -->
  <section id="summary-errors-block"></section>
  <details id="summary-details"></details>
  <section id="summary-qr-anchors-block">
    <pre id="summary-qr-anchors"></pre>
  </section>
  <dd id="summary-failed-writes"></dd>
  <dd id="summary-zip-size"></dd>
  <dd id="summary-zip-files"></dd>
  <div id="summary-map-container"></div>
  <button id="btn-share-session"></button>
  <button id="btn-view-logs"></button>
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
- **Errors**: no block without any, failed writes told when no error line names them
- **Details**: folded for each recording, opened by a declined code
- **ZIP stats**: Human-readable size, file count, placeholder while packaging
- **Share session**: Button visibility, and the hand-off itself. The
  Web-Share-then-download dance is NOT implemented here any more - it is the
  framework's `shareOrDownloadBlob` (`storage/share-or-download.ts`), which
  also owns the `<a download>` fallback this file used to carry a second
  copy of. Its four outcomes are tested there; this file is only the button
  wiring.
- **Map**: destroyed immediately on hide, not deferred; "No GPS path recorded" of the last recording is gone when the next has a path
- **formatFileSize**: Re-exported utility sanity tests

Run tests:

```bash
npm run test:unit -- src/ui/session-summary.test.ts
```

## Related Files

- [index.html](../../index.html) - HTML markup for the panel
- [main.ts](../main.ts) - Initialization and `handleStopRecording` integration
- [README.md](../../README.md#session-summary-panel-summary-state) - Spec definition
