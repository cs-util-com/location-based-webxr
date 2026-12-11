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
- `exportFrameOf(frame)` - an 8-bit RGBA copy of a `LabFrame` with its
  pose, intrinsics, `timeMs` and `readbackMs` (`BurstExportFrame`), a
  third of the float frame's bytes; the session keeps these for Save.
- `burstExportFilename(now = new Date())` - returns
  `burst-lab-YYYY-MM-DD_HH-MM-SSutc.zip`.
- `buildBurstExportZip({ frames, settings, result, build })` (`frames` as
  `BurstExportFrame`s) - returns a
  `Promise<Blob>` (`application/zip`) containing:
  - `burst.json`:
    - `build`: build stamp from `getBuildInfo()` (or `null` when not
      injected);
    - `settings`: `{ frames, cropSize, scale, spacingMs, merge }` (`merge`
      is the method picked for 1x, `robust` or `denoise`);
    - `reference`: 0-based index of the reference frame;
    - `merge`: the method that ran, `robust`, `denoise` or `drizzle` (2x
      is always `drizzle`);
    - `timingsMs`: time per merge stage in ms, in run order, ending in
      `total` (`LabMergeResult.diagnostics.stagesMs`);
    - `quality`: `noiseSingle`, `noiseMerged`, `noiseReduction`,
      `edgeWidthSingle`, `edgeWidthMerged`, `edgeWidthChange`,
      `edgeWidthChangeUnsharpened`, `edgePairs`, `edgePairsUnsharpened`,
      `edgesLost`, `gate` and
      `sharpened` (a number the merge could not
      measure, NaN, is written as `null` by JSON);
    - `skippedDuplicates`: count of skipped duplicate camera frames;
    - `summary`: the summary lines shown on the page;
    - `frames`: per kept frame `{ index, file, timeMs, readbackMs, pose: { position, quaternion }, intrinsics, method, shift, peak, gain, offset }`; `peak` (drizzle registration peak, `null` for robust), `gain` (the exposure gain the merge applied) and `offset` (robust fitted brightness offset, `null` for drizzle) are `null` for an unselected frame.
  - `single.png`: sharpest frame (bicubic-upscaled to the merge's size).
  - `merged.png`: merged result.
  - `frames/frame-00.png`, `frames/frame-01.png`, ...: every kept crop
    frame as a lossless PNG, indexed 0-based to match `burst.json`.

## Invariants

- PNG chunk checksums come from the framework's one CRC-32,
  `gps-plus-slam-app-framework/utils/crc32`.

- Nothing is uploaded or persisted locally; the caller hands the returned
  `Blob` to `storage/share-or-download.ts`.
- No GPS or location data is written: every pose is in the WebXR AR
  session's `local` reference frame.

## Tests

- `burst-lab-export.test.ts`: PNG header and lossless pixel round-trip
  (small and multi-DEFLATE-block images), full ZIP round-trip via
  `@zip.js/zip.js` verifying every entry name, dimensions, `burst.json`
  fields (`peak`, `gain` and `offset` per frame, `merge`, `timingsMs`
  and the `quality` keys included), absence of location
  data, the 8-bit frame copy, and UTC filename formatting.
- `burst-lab-export.property.test.ts`: deterministic `fast-check` RGB
  round-trip and independent PNG chunk CRC-32 verification across random
  dimensions and the 65535-byte DEFLATE block boundary.
