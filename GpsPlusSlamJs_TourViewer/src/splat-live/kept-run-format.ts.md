# kept-run-format.ts

## Purpose

What the live page stores of its run, and the check of what comes back.

## Public API

- `RunStart` - what one piece was begun with: the recording's file name, the worker's `setup`,
  `job` and `bend`, the photos as they were read, and `source` (`RunSource`): what the
  saved zip says of the recording. Enough to go on and to save without the recording.
  `plan` lists the pieces the run makes, `scan` is the scan of this phone it was made from. A
  start without `scan` is one of a chosen file, or of a page from before scans were known.
- `numberOf(start)`, `plannedNumbers(start)` - the piece's number, and those of all pieces.
- `withoutPhotos(start)` - what stays of a piece that is over: its first photo, where the
  view stands when it comes back.
- `RunRecord` - the one record. For each piece that has a splat (`PartRecord`) it names the
  start's file and the newest splat's, both with their sizes, and holds the step, `carry`
  (the scene's size, the step of the last adding) and how it ended (`over`, `result`).
  `saved` says of one of two splats that it is in a file; missing, it is not.
  `sharper` says the same (`SplatRecord`) of the longer run that makes a finished splat
  sharper, whose file lies beside the first one. For
  the run: its own name, the pieces left out and why, the recording's file while pieces
  wait, how often it went on since a splat was stored (`tries`), and the log.
- `startFile(start) -> { file, textBytes }` - the start as one file: its text, then the
  photos one after the other.
- `readStart(file, textBytes) -> RunStart | null` - null for one that cannot be used. Its
  photos stay on the disk until they are read. Rejects where the disk gives no text.
- `RUN_VERSION`, `RUN_READERS` - for `judgeRecord` (`../splat-trainer/kept-records.ts`).

## Invariants & assumptions

- **What comes back is untrusted:** every field of both files is checked, a camera's focal
  length and the scene's size to be over 0, the photos' sizes to add up to the file, one
  photo for each of the job's.
- **The depth readings are left out.** They only make start splats, and a piece is stored
  from its first trained splat on. They would be the largest part of the text.
- The start is written once and never changed. The record's `version` counts for both.
- `pieces` of the start is how many pieces the walk was planned in. Missing, it means one.
  Missing, `plan` means this piece alone.
- **Version 1 knew one piece, the walk's first.** Its reader makes a record of today's form of
  it, named after its start's file; the next write stores that form.
- **Version 2 knew no longer run:** its reader adds `sharper: null`. A page of that version
  that is still open leaves a record of today alone, and says that a newer one made it.
- **Measured lines** (`source.measurements`) are optional and raise no version: a run from
  before them has none, and an older page passes over them. Damaged ones are left out by `readStart`;
  they never cost the splat.
- `version` stays at the top of the record in every format: an older page knows a newer
  record by nothing else.
- Everything stays in the browser. The start holds the recording's file name.

## Tests

`run-keeper.test.ts` (there and back, damaged files, the measured lines); `sharper-kept.test.ts` (the longer
run, records of version 2).
