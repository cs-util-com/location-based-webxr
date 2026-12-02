# Complete zip: space estimate when the append falls back

## What happens now

- The unfinished-recordings sheet warns about too little free space before a write (`selectSpaceShortfall` in `src/state/unfinished-sheet-slice.ts`).
- When the matcher found that every existing entry in the matched zip keeps its size (`allExistingSizesMatch: true`), the space estimate uses the in-place append's ~2x figure. When any existing entry differs in size (or the match does not confirm equal sizes), it uses the full rebuild's ~3x figure.
- Existing `sparse/` models are carried over unchanged instead of being re-derived, so a matched zip whose actions and images are only missing entries takes the append path unless the browser refuses `createWritable({ keepExistingData: true })`, `seek`, or `truncate`, or the directory itself cannot be appended.
- When a fallback rebuild runs out of space, the writable is aborted and the zip stays unchanged. No data is lost, but the user gets no extra warning if the fallback was caused by browser API refusal rather than a size mismatch.

## What remains unmeasured

- Whether Chrome for Android allows `keepExistingData`, `seek`, and `truncate` on a zip picked from Download.
  - If Chrome for Android allows them, the 2x figure for matching-size zips is accurate.
  - If Chrome for Android refuses any of them for such files, every incomplete write is a rebuild and the figure should stay at 3x regardless of size matches.
- Measure on a phone: pick a recorder zip from Download, run "Complete zip", and read which path the log line names.
