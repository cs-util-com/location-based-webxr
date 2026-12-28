# trainer-page-store.ts

## Purpose

Creates the splat trainer page's store and runs its side effects as
listeners: reading the chosen recording, probing the graphics card,
running the trainer on whichever stretch the state says is training (and
aborting it the moment the state says otherwise), and saving.

## Public API

- `TrainerPageDeps` - `{ adapter, handheld?, linesUp?, read, plan, line, write, download,
onSave?, logText?, keepLook? }`: the
  trainer, the recording reader (`read(file, onProgress)`, the page's is
  `readSplatInputs` with its `onProgress`), the window planner
  (`windowPlanner()`), the walked line through its photos
  (`line(captures)`, the page's is `walkedLine` with the planner's jump
  speed), a write into a picked file handle, a download
  that resolves false when cancelled, `onSave(note)`, told each step of a
  save, `logText()` for the current text after `started` and before packing,
  and `keepLook(picture)`, what a
  finished stretch keeps of its look: `{ small, sharp }` (`kept-look.ts`;
  the page's keeps a 480 px picture and a 1200 px JPEG; absent, the
  picture is kept as it is).
  `stepGain(stretch)` says how many times the first version's steps a sharper
  one trains.
- `SaveNote` - `started`, `packed` with the file's `bytes`, `saved`
  (with `download` when only a download was started),
  `cancelled`, or `failed` with its `message` and the file `names` that may
  stand in it.
- `TrainerSideTables` - `files`, `inputs` and `plans` keyed by recording
  id; `previews`, `sharpLooks` (a finished stretch's encoded copy for the
  loupe) and `splats` keyed by stretch id; `sharper` holds the
  same three tables of the sharper versions. The recording's file
  stays in `files` while it trains: every stretch's `TrainRequest`
  carries it, for the GPU trainer's photos.
- `createTrainerPageStore(deps) -> { store, sides, probe, chooseRecording,
save, dispose }`.
  - `probe()` - runs the adapter's probe; a throw counts as no WebGPU. On a
    `handheld` device built-in graphics count as `ready`: it has no others, so
    there is nothing to warn of.
  - `chooseRecording(file)` - from the start or census only; gives the
    recording a fresh id so a late read of an earlier file is ignored.
  - `save(pick)` - `pick` is the save dialog's promise, asked for in the
    click before anything awaits. Cancelled ends quietly, an unavailable
    dialog falls back to a download (told apart in the state, since nothing says
    whether it was kept), any error ends in `saveFailed`. A
    picked file the save did not write is released with the framework's
    `releaseUnusedPick` (never deleted, since the browser may already have
    emptied it), and its sentence goes into `saveFailed`'s `left`.
  - `dispose()` - aborts the job and removes the listeners.

## Invariants

- **A sharper run touches only `sides.sharper`:** it is given those tables
  alone. What a stopped, failed or poor one left there is dropped.

- Exactly one job runs, keyed by stretch id and attempt; any change of
  that key aborts the old job first. A stopped or queued stretch loses
  its preview. Every preview picture that is replaced or dropped is
  closed (`ImageBitmap.close()` where it has one), and a picture that
  arrives after its job was aborted is closed at once. When a stretch
  finishes, its full-size look is swapped for `keepLook`'s small picture
  and closed, and its sharp copy goes into `sharpLooks`; a look that
  cannot be kept is dropped; a look replaced meanwhile is left alone and
  the small picture closed. A new look or a dropped one also lets go of
  the stretch's sharp copy, so a second attempt never shows the first
  one's in the loupe.
- A trainer that reports `cancelled` without the page asking for it is
  judged as `failed`: only the page's own stop is never judged.
- A request carries the stretch's `timeScale` and, for a second try after a
  failure, `lessMemory`.
- **A run that ended by itself or at its time limit leaves a splat and a
  picture; a failed one leaves neither.** One that should have a splat and has
  none (but in practice) counts as failed.
- A trainer that throws, or a judge that throws, ends the try as failed ("the
  trainer stopped"), so the run never hangs. A failed run is judged by `failedJudgement`, so the
  stretch says why ("Training stopped: ...") and carries `retryHelps:
false` when a second try cannot help.
- The reader's progress becomes `readProgressed` only when its whole
  percent changes (the first report always), so a recording of thousands
  of entries re-renders the page about a hundred times at most; a report
  for a recording no longer read is dropped.
- A read error refuses the recording with the reader's reason and
  refusal code; a throwing planner refuses it with the planner's message.
  Neither leaves a stuck "Reading" or keeps inputs or plans.

## Tests

`save-package.test.ts` checks when the live log is read.

`sharper-store.test.ts`: every ending of a sharper run, with the first version's
splat, picture, sharp copy and saved file compared before and after.

`trainer-page-store.test.ts`: the real reader on synthetic recordings
(census, planned windows, refusals), the read's progress in whole-percent
steps, the practice trainer on a manual
clock (a whole run, stop aborting the job with no timer left, continue,
a throwing trainer, an unasked cancel, preview pictures closed, the
small picture and sharp copy kept or the look dropped, a failure's words, the second try with less memory and what it is asked with), and
saving (picked, cancelled, download, failed then retried, the picked file
released, each step told), with the saved zip read back.
