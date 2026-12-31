# `state/splat-scan-options.ts`

## Purpose

The recorder's splat mode: its switch in the page address, and the recording options that are in force while it is on.

## Public API

- `splatScanFromSearch(search) -> boolean`: true when the `for` parameter is `splat`, in any case and with spaces around it. Any other value gives the normal recorder. Never throws.
- `splatScanOptions(own) -> RecordingOptions`: the options of a scan. Of `own`, the user's stored options, only `arCrashIsolation` is taken over, with its depth sensing always on, since there is no splat without depth. Returns a new object that shares nothing with `own` or the defaults.
- `SPLAT_SCAN_PERMISSIONS`: what Enter AR insists on in a scan: AR, the camera and the storage. The location is asked for, but not needed.

## Invariants and assumptions

- Nothing is stored: a visit in this mode never changes the user's own settings. `own` comes from `loadRecordingOptions`, which validates it.
- The options in force go into the recording's first action, as in the normal recorder.
- Images: `SPLAT_CAPTURE_IMAGE_PRESET` (every 250 ms, a third of the camera's size) with the motion and quality filters on. Depth with color at the default rate and grid.
- Drawn: only the reconstructed mesh, as lines, so that a person sees what was captured. `occluderDebugStyle` says `wireframe`, which the recording carries; the live view draws the lines that turn green instead ([`occupancy-stack.ts`](../visualization/occupancy-stack.ts.md), `viewCoverage`). Photos, cubes, compass, GPS markers and the performance numbers are off; what is captured does not depend on them.
- Every switch a scan depends on is set by name, also where it equals the default.

## Example

```ts
const options = splatScanFromSearch(location.search)
  ? splatScanOptions(loadRecordingOptions())
  : loadRecordingOptions();
```

## Tests

- `splat-scan-options.test.ts`: the accepted spellings, the value of every group against a user who changed them all, the crash workaround, no shared objects.
- `main.splat-scan-wiring.test.ts`: the stored options are byte-equal after a visit, and AR gets these options.
- `splat-scan-options.property.test.ts`: whatever the user has set, only the crash workaround reaches a scan.
