# `recording/zip-name-hint.ts`

## Purpose

Builds an approximate zip filename hint from a recording folder's UTC start time for cards whose real zip filename is unknown.

## Public API

- `ZIP_NAME_HINT_WINDOW_MS` (15 minutes): how far before Start the save dialog may have been opened when `generateSessionFilename` chose the suggested name.
- `ZIP_NAME_HINT_REASON`: one short line explaining why the hint is not exact (UTC timestamp, taken when the save dialog opens on the setup screen before Start, and renameable in that dialog).
- `zipNameHintForSession(sessionName)`: returns `"probably named YYYY-MM-DD_HH-…utc.zip"` when `[start - 15 min, start]` stays within one UTC hour, `"probably named YYYY-MM-DD_HH-… or YYYY-MM-DD_HH-…utc.zip"` when the window crosses an hour or UTC midnight boundary, or `null` when `recordingStartOf(sessionName)` returns `null`.

## Invariants and assumptions

- Reuses `recordingStartOf` (framework) and `generateSessionFilename` (`storage/external-file-storage.ts`) so the prefix format stays coupled to the real filename generator.
- Because the window is under 60 minutes, it spans at most two consecutive UTC hours.

## Tests

`zip-name-hint.test.ts`:

- window inside one UTC hour (including the exact `:15:00` boundary and every minute in the window);
- window crossing an hour boundary (including `:14:59`);
- window crossing midnight UTC and month/year boundaries;
- null for non-timestamp or calendar-impossible folder names;
- reason line covering UTC, save-dialog timing before Start, and renaming.
