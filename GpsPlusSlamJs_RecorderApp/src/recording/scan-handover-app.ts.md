# `recording/scan-handover-app.ts`

## Purpose

After a recording: gives the finished zip to the splat page, so that the person taps "Create splat" and nothing else. At once after a scan for a splat, else once they ask for it. The steps on the disk are the framework's `storage/scan-handover.ts`; this module decides when they run and tells the store (`state/scan-handover-slice.ts`).

## Public API

- `createScanHandOver({ nav, files, getStore, atOnce }) -> ScanHandOver`. `atOnce`: make the copy without being asked.
- `offer(zip, released)` (`HandOverScan`): `zip` was written to the chosen file and its size read back equal; `released` is what came of the browser copy. Returns at once and never throws.
- `begin()`: the person asks for the splat. Resolves with the id of the scan once the way on is open, or with null when nothing is offered or the release was refused. Never rejects.
- `forget()`: the recording is left; lets go of its zip.

## Invariants

- **A normal recording is copied only on the tap:** the copy takes the room of a second zip, and the place of an older scan that waits for the splat page.
- **A refused release stops it:** the file may not hold the whole recording then. No copy, no handle, no way on; the browser copy is still there. An offer is taken back.
- **A recording that lacks something for a splat (`scanLacks`) is not handed over:** its copy would push out an older one that may be good. The page says so (`ui/end-page-model.ts`).
- **It never delays or causes a release.** It holds the bytes of the zip itself, so a new recording that clears the shared zip does not disturb it.
- **The way on opens also without a copy:** the scan is safe in its file, and the splat page asks for it. That holds for a storage that never answers too, after 30 s and one more second for each MB, counted from the end of the release.
- The handle of the file is kept beside the copy (`scan-file-handles.ts`), because the recorder forgets its own with the release.

## Example

```ts
const handOver = createScanHandOver({
  nav: navigator,
  files,
  getStore,
  atOnce: false,
});
handOver.offer(writtenZip, recordingWrittenToFile(ref, proof));
const id = await handOver.begin(); // on the tap
```

## Tests

- `scan-handover-app.test.ts`: each outcome of the release, a scan without photos or depth, a copy that fails, a storage that never answers, a new recording in between, and the offer: copied only when asked for, taken back, forgotten.
