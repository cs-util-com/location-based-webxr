# `burst-lab-export.ts` (EXPERIMENTAL)

## Purpose

Builds the downloadable/shareable ZIP archive for a completed burst in
`experimental-burst-photo-lab.html`, using the framework's
`storage/pack-files-as-zip.ts` (store-mode ZIP) and a pure lossless 8-bit
RGB PNG encoder.

## Public API

- `encodeRgbaPng(rgba)` - encodes top-left RGBA pixels into a lossless
  8-bit RGB PNG using uncompressed DEFLATE blocks (deterministic,
  synchronous, works in Node and browsers without canvas).
- `burstExportFilename(now = new Date())` - returns
  `burst-lab-YYYY-MM-DD_HH-MM-SSutc.zip`.
- `buildBurstExportZip({ frames, settings, result, build })` - returns a
  `Promise<Blob>` (`application/zip`) containing:
  - `burst.json`:
    - `build`: build stamp from `getBuildInfo()` (or `null` when not
      injected);
    - `settings`: `{ frames, cropSize, scale, spacingMs }`;
    - `reference`: 0-based index of the reference frame;
    - `skippedDuplicates`: count of skipped duplicate camera frames;
    - `summary`: the summary lines shown on the page;
    - `frames`: per kept frame `{ index, file, timeMs, readbackMs, pose: { position, quaternion }, intrinsics, method, shift }`.
  - `single.png`: sharpest frame (bicubic-upscaled to the merge's size).
  - `merged.png`: merged result.
  - `frames/frame-00.png`, `frames/frame-01.png`, ...: every kept crop
    frame as a lossless PNG, indexed 0-based to match `burst.json`.

## Invariants

- Nothing is uploaded or persisted locally; the caller hands the returned
  `Blob` to `storage/share-or-download.ts`.
- No GPS or location data is written: every pose is in the WebXR AR
  session's `local` reference frame.

## Tests

- `burst-lab-export.test.ts`: PNG header and lossless pixel round-trip
  (small and multi-DEFLATE-block images), full ZIP round-trip via
  `@zip.js/zip.js` verifying every entry name, dimensions, `burst.json`
  fields, absence of location data, and UTC filename formatting.
