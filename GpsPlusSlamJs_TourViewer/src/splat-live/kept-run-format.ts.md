# kept-run-format.ts

## Purpose

What the live page stores of its run, and the check of what comes back.

## Public API

- `RunStart` - what a run was begun with: the recording's file name, the worker's `setup`,
  `job` and `bend`, the photos as they were read, and `source` (`RunSource`): what the
  saved zip says of the recording. Enough to go on and to save without the recording.
- `RunRecord` - the one record. It names the start's file and the newest splat's, both
  with their sizes, and holds the step, `carry` (the scene's size, the step of the last
  adding), how the run ended (`over`, `result`), how often it went on since this splat
  was stored (`tries`), and the log.
- `startFile(start) -> { file, textBytes }` - the start as one file: its text, then the
  photos one after the other.
- `readStart(file, textBytes) -> RunStart | null` - null for one that cannot be used. Its
  photos stay on the disk until they are read. Rejects where the disk gives no text.
- `RUN_VERSION`, `RUN_READERS` - for `judgeRecord` (`../splat-trainer/kept-records.ts`).

## Invariants & assumptions

- **What comes back is untrusted:** every field of both files is checked, a camera's focal
  length and the scene's size to be over 0, the photos' sizes to add up to the file, one
  photo for each of the job's.
- **The depth readings are left out.** They only make start splats, and a run is stored
  from its first trained splat on. They would be the largest part of the text.
- The start is written once and never changed. The record's `version` counts for both.
- `pieces` of the start is how many pieces the walk was planned in. Missing, it means one.
- `version` stays at the top of the record in every format: an older page knows a newer
  record by nothing else.
- Everything stays in the browser. The start holds the recording's file name.

## Tests

`run-keeper.test.ts` (there and back, damaged files).
