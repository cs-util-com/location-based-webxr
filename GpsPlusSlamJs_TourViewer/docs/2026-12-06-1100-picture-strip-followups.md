# Picture metadata strip: follow-ups

Items on `src/editor/picture-metadata.ts` that are not about a field it
lets through (those are in
`docs/2026-12-06-1050-avif-free-form-fields-followups.md`).

## The AVIF data check is quadratic in mdats and extents

- **Status: open.**
- **What:** `checkAvif` checks that every byte of each `mdat` is claimed
  by an item: for each `mdat` it filters all extents (`mdats.every`
  over `filledBy`), and then filters all extents again against all
  `mdat`s (`outside`). Both are mdats x extents.
- **Why it matters:** it runs on the main thread while a picture is
  added, and nothing bounds either count but the file's size. A crafted
  file with thousands of `mdat`s and extents could hold the page for a
  noticeable time. A real AVIF has one `mdat` and a few extents.
- **How to close it:** sort the extents by start once and walk them
  with the `mdat`s in file order (linear after the sort), or cap the
  number of `mdat`s and extents a still picture may have and refuse
  past it.
- **Tests:** a fixture with many `mdat`s and extents taken within a
  time bound; the layout sweep in `picture-metadata.property.test.ts`
  still taken.

## A JPEG restart marker behind fill bytes is refused

- **Status: open.**
- **What:** inside a scan's data, the strip steps over `ff 00` and the
  restart markers `ff d0` to `ff d7`. A restart marker with fill bytes
  before it (`ff ff d0`) ends the scan there, and the marker walk then
  refuses the file. The standard allows fill bytes before any marker.
- **Why it matters:** fail-closed, so nothing leaks: such a picture is
  refused in words rather than kept. A creator whose camera writes it
  cannot add the picture as it is.
- **How to close it:** in the scan walk, skip a run of `ff` fill bytes
  and then test the byte after it for `00` or a restart marker.
- **Tests:** a fixture built from bytes with fill bytes before a restart
  marker, taken, its scan data byte-identical.

## An unreachable PNG length row

- **Status: open.**
- **What:** `PNG_LENGTHS` holds `["IHDR", [13, 13]]`, but the walk
  already refuses a file whose first chunk is not a 13-byte IHDR, and a
  second IHDR is refused before the length table is read. The row can
  never decide anything.
- **Why it matters:** a reader may think the table is what bounds IHDR.
- **How to close it:** drop the row, or keep it and drop the earlier
  check, so one place says it.
- **Tests:** the existing IHDR refusals still pass.

## The property sweep holds the PNG colour type and the JPEG kind fixed

- **Status: open.**
- **What:** `pngArb` in `src/editor/picture-metadata.property.test.ts`
  builds every PNG with `pngWith`, which writes colour type 6 at 8 bits
  and no palette. So `PNG_BY_COLOUR` is only read at colour type 6, and
  the `PLTE`, `hIST` and palette `tRNS` rules are never reached by the
  sweep. `jpegArb` never sets `progressive`, so `SOF2` and the
  progressive scan shapes are swept by one example test only.
- **Why it matters:** the file's docblock says it sweeps the parameters
  the conclusions rest on, and the colour type is the parameter four
  rules read. The unit tests in `picture-metadata.test.ts` read every
  `PNG_BY_COLOUR` row and the palette ceilings, so this is a gap in
  coverage, not a known leak.
- **How to close it:** give `pngWith` options for the colour type, bit
  depth and a palette (with `hIST` and a palette `tRNS`), and sweep them
  in `pngArb`; sweep `progressive` in `jpegArb`.
- **Tests:** the sweeps keep taking every legal layout unchanged and
  refusing every one with metadata.
