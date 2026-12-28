# run-recorder.ts

## Purpose

Writes the splat trainer's run log (`run-log.ts`). It stands around the
recording reader, the window plan and the trainer, hands everything on
unchanged, and writes down what each did and how long it took, so that one
trial on a phone answers how fast it trained, whether it slowed down, what
stopped it and what came out.

## Public API

- `createRunRecorder({ log, now, date, search, settings, battery, guard, hasWakeLock })`:
  - `reader(read)` - a reader that begins a new log and writes the zip's
    size, the time it took, the photos and depth readings, or why the
    recording was refused. Each read starts with the local date and time
    from `date()`, including the UTC offset, then the trainer switches from
    `search` or `none`. Only trainer, positions and phone settings are logged.
    Values are decoded before `withoutNames`. A file or address hides the
    whole value, and free text is redacted.
  - `planner(plan)` - a planner that writes how many stretches there are and
    how many photos the thinning left out, or why planning failed (the error
    goes on to the caller).
  - `trainer(adapter)` - a `TrainerAdapter` that writes the stretch's lines
    (below).
  - `training()` - the start function for `duringTraining`: the battery, the
    screen's wake lock (`guard`, which is `guardRun`), whether the page was
    hidden, and why the training ended.
  - `saving(note)` - the store's `onSave`: a save begun, the size of the
    file once it is made, and saved (or its download started), cancelled or failed with the reason.
- `settingsText(profile, settings)` - the profile (`phone` or `computer`)
  and the values a run trains with, under the names the address uses.
- `withoutNames(text, names)` - `text` with the given names, and every word
  or double-quoted passage that looks like a file or a path, replaced by
  `[file]`; web addresses stay.
- `RunRecorderDeps`.

## A stretch's lines

1. Its length, "with less memory" for a second try after a failure, its photos (to train on, held out, left out) and its time
   limit.
2. The way to training, growing in place: photos read, library loaded,
   seeds made, graphics card prepared, each with its seconds, the size the
   photos train at, and what it does now.
3. The steps done of those planned, the seconds trained, the splats, and
   steps a second for each half minute, growing in place. A phone that gets
   hot shows as a falling row.
4. How it ended: steps, seconds, the splats at the start and at the end,
   sharpness at the held-out photos and at the camera, that memory
   ran out when something said so, and the reason when it failed or the
   graphics card was lost.

Where a sharper version corrects the photos' positions, one line says whether they
were used and, if not, why; WebAssembly yes or no; the seconds of each part; the photos
linked, carried along and left out of the check; how far neighbours moved; and the
lens. One more line says so when the training worker had to let go of them.

Between them stands the first error the graphics card reported on its own
(out of memory, a refused command), when there was one. The stretch goes on.

Lines 2 and 3 change as it goes and are stored each time, so the log of a
tab that died shows the stage and the last step. They keep the time they
began at.

## Invariants & assumptions

- **No name of a file, a photo or a place.** The recording's name is never
  written. Error texts can carry one: a stretch's reason loses the
  recording's photo entries and whatever looks like a file or a path. A
  refused recording keeps its whole reason, the bracket with the cause of an
  unreadable zip included; only the refusal of a zip with several recordings
  ends before its bracket, which lists the folders. A name without an ending
  or a slash that is neither the recording's nor an entry's would get
  through.
- A figure of the speed row ends at the first report past 30 s (Splat.js
  reports every 2 to 8 s), so it covers 30 to 38 s; one over more than 45 s
  says how long. A rest of 5 s or more at the end gets a figure of its own.
  The first figure includes the graphics card's warm-up.
- The times are wall-clock times on the page's side, except those the
  worker measured itself and sent as a `RunNote` (`trainer-adapter.ts`).

## Example

```ts
const recorder = createRunRecorder(deps);
createTrainerPageStore({
  adapter: recorder.trainer(adapter),
  read: recorder.reader(read),
  plan: recorder.planner(windowPlanner(settings)),
  line: (captures) => walkedLine(captures, settings.jumpSpeedMPerS),
});
duringTraining(store, () => recorder.training());
```

The settings line names the steps of both versions, and a sharper version's
lines begin with "stretch N sharper".

## Tests

`run-recorder.test.ts` checks run dates, switch redaction, the settings of both profiles; names taken out and
words kept; the recording's lines, read, refused and thrown, without its
name; the cause in brackets kept and the folders left out; a planner that
throws; a whole stretch line by line; the stage and last step at every
moment; a gap in the reports; a lost card, a failure and a graphics card's
error with their reasons; a save begun, saved, cancelled and failed;
the battery, the wake lock (held, lost, missing, refused) and the hidden
page. The browser test
`playwright-tests/splat-trainer-gpu.spec.js` reads the stored log of a run
with a stand-in library.
