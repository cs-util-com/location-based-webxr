# Complete zip: space estimate when the append falls back

## What happens now

- The unfinished-recordings sheet warns about too little free space before a write (`selectSpaceShortfall` in `src/state/unfinished-sheet-slice.ts`).
- For a card whose zip match is `incomplete`, the figure is the in-place append's: about 2 times the zip's size.
- Whether the append runs is only decided during the write, in `tryAppendZip` (`src/recording/complete-zip.ts`). It falls back to the full rebuild, which needs about 3 times the zip's size, when:
  - an entry in the zip has another size than the browser copy's file (derived `sparse/` files written by an earlier sync are a likely case);
  - the zip's directory is unreadable, encrypted, split or Zip64-inconsistent;
  - the browser refuses `createWritable({ keepExistingData: true })`, `seek` or `truncate`.
- When the rebuild then runs out of space, the writable is aborted and the zip stays unchanged. No data is lost, but the user got no warning.

## Why it is not changed yet

- The right figure depends on how often the append falls back on a real phone, which is not measured.
  - If Chrome for Android allows `keepExistingData`, `seek` and `truncate` on a zip picked from Download, and sizes match, the append runs and the 2x figure is right.
  - If Chrome for Android refuses any of them for such files, every incomplete write is a rebuild and the figure should be the rebuild's 3x.

## Options

- Decide the fallback reasons that can be known before the write (directory checks and size mismatches) at match time, and cost the rebuild for those cards.
- Or show the rebuild's figure as the warning and the append's as the hoped-for case, in one line.
- First measure on a phone: pick a recorder zip from Download, run "Complete zip", and read which path the log line names.
