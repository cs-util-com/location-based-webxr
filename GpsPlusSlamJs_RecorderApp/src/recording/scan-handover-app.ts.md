# `recording/scan-handover-app.ts`

## Purpose

After a scan for a splat: gives the finished zip to the splat page, so that the person taps "Continue" and nothing else. The steps on the disk are the framework's `storage/scan-handover.ts`; this module decides when they run and tells the store (`state/scan-handover-slice.ts`).

## Public API

- `createScanHandOver({ nav, files, getStore }) -> HandOverScan`
- `HandOverScan(zip, released)`: `zip` was written to the chosen file and its size read back equal; `released` is what came of the browser copy. Returns at once and never throws.

## Invariants

- **Only the splat mode has it.** `main.ts` gives it to the Stop flow in that mode only, so the normal recorder writes nothing for the splat page.
- **A refused release stops it:** the file may not hold the whole recording then. No copy, no handle, no way on; the browser copy is still there.
- **A scan without a photo or without depth is not handed over:** no splat can be made of it, and its copy would push out an older one that may be good. The end page says so (`ui/splat-scan-surface.ts`).
- **It never delays or causes a release.** It holds the bytes of the zip itself, so a new recording that clears the shared zip does not disturb it.
- **The way on opens also without a copy:** the scan is safe in its file, and the splat page asks for it. That holds for a storage that never answers too, after 30 s and one more second for each MB, counted from the end of the release.
- The handle of the file is kept beside the copy (`scan-file-handles.ts`), because the recorder forgets its own with the release.

## Example

```ts
const handOver = createScanHandOver({ nav: navigator, files, getStore });
handOver(writtenZip, recordingWrittenToFile(ref, proof));
```

## Tests

- `scan-handover-app.test.ts`: each outcome of the release, a scan without photos or depth, a copy that fails, a storage that never answers, a new recording in between.
