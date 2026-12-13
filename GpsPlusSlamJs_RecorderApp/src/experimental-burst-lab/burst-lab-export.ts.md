# `burst-lab-export.ts` (EXPERIMENTAL)

## Purpose

Builds the downloadable/shareable ZIP archive for a completed burst in
`experimental-burst-photo-lab.html`, using the framework's
`storage/pack-files-as-zip.ts` (store-mode ZIP) and a pure lossless 8-bit
RGB PNG encoder.

## Public API

- `encodeRgbaPng(rgba)` - encodes top-left RGBA pixels into a lossless
  8-bit RGB PNG using uncompressed DEFLATE blocks (deterministic,
  synchronous, works in Node and browsers without canvas). The scanlines
  go straight into the one output buffer (about 5.1 MB for a whole frame
  of 886 x 1920).
- `burstExportFilename(now = new Date())` - returns
  `burst-lab-YYYY-MM-DD_HH-MM-SSutc.zip`.
- `buildBurstExportZip({ frames, settings, result, build })` (`frames`
  the burst's `LabFrame`s, 8-bit) - returns a
  `Promise<Blob>` (`application/zip`) containing:
  - `burst.json`:
    - `build`: build stamp from `getBuildInfo()` (or `null` when not
      injected);
    - `settings`: `{ frames, cropSize, scale, spacingMs, merge }`
      (`cropSize` is `'whole'` or the square's px; `merge` is the method
      picked for 1x, `robust` or `denoise`);
    - `frameSize`: `{ width, height }` of every frame in px;
    - `reference`: 0-based index of the reference frame;
    - `merge`: the method that ran, `robust`, `denoise` or `drizzle` (2x
      is always `drizzle`);
    - `timingsMs`: time per merge stage in ms, in run order, ending in
      `total` (`LabMergeResult.diagnostics.stagesMs`);
    - `quality`: `noiseSingle`, `noiseMerged`, `noiseReduction`,
      `edgeWidthSingle`, `edgeWidthMerged`, `edgeWidthChange`,
      `edgeWidthChangeUnsharpened`, `edgePairs`, `edgePairsUnsharpened`,
      `edgesLost`, `gate` (always `merged` in the lab) and
      `sharpened` (a number the merge could not
      measure, NaN, is written as `null` by JSON);
    - `skippedDuplicates`: count of skipped duplicate camera frames;
    - `summary`: the summary lines shown on the page;
    - `frames`: per kept frame `{ index, file, timeMs, readbackMs, pose: { position, quaternion }, intrinsics, width, height, method, shift, peak, gain, offset }` (`intrinsics` of that frame: of the uncropped image for a whole frame); `peak` (drizzle registration peak, `null` for robust), `gain` (the exposure gain the merge applied) and `offset` (robust fitted brightness offset, `null` for drizzle) are `null` for an unselected frame.
  - `single.png`: sharpest frame (bicubic-upscaled to the merge's size).
  - `merged.png`: merged result.
  - `frames/frame-00.png`, `frames/frame-01.png`, ...: every kept frame
    at its full size as a lossless PNG, indexed 0-based to match
    `burst.json`.
- Rejects frames of different sizes with `RangeError`
  (`assertSameFrameSize`).
- Every PNG (the frames, `single.png` and `merged.png`) is a lazy entry
  of `packFilesAsZip`: it is encoded when the ZIP writer reaches it, so
  one PNG is held at a time, and the packer gathers the ZIP in Blob
  segments, so the ZIP is held once.
- Size and memory: store mode and stored DEFLATE blocks, so the ZIP is
  about the raw RGB size. Measured in Node on 16 synthetic whole frames
  (886 x 1920): the ZIP is 91.9 MB and takes about 1.9 to 2.2 s to build
  on a desktop. The live memory grew by 107 to 108 MB over the burst and
  the result (with every PNG encoded up front and zip.js's `BlobWriter`
  it grew by 238 to 330 MB). The lab's budget counts this (see
  `labPeakBytes` in `burst-lab-burst.ts.md`). Not measured on a phone.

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
  data, whole non-square frames at full size with `frameSize`, the
  per-frame size and the uncropped intrinsics, a mixed-size burst
  refused, every PNG handed to the packer as a lazy entry (a pass-through
  spy on `packFilesAsZip`), the pixels of each frame, the single and
  the merged read only during their own entry's load (each image counts
  the reads of its pixel data, and the spy wraps every lazy load: its
  own image goes from no reads to some and no other image is read, so a
  PNG encoded up front or a first load that encodes every image fails),
  and UTC filename formatting.
- `burst-lab-export.property.test.ts`: deterministic `fast-check` RGB
  round-trip and independent PNG chunk CRC-32 verification across random
  dimensions and the 65535-byte DEFLATE block boundary.
