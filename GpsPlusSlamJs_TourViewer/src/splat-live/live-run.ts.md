# live-run.ts

## Purpose

One run, from the chosen file to its end, or from where an earlier visit left it.

## Public API

- `createLiveRun(deps) -> { open(file), name(), resume(), pause(), goOn(), goodEnough(),
hidden(), saved(), startAr(request), pack(), files(), pictureLost(), dispose() }`. `pack()` and `files()` are null before the
  first renewal.

## Invariants & assumptions

- Takes the file into memory (`file-in-memory.ts`) and reads only that copy.
- Reads the recording, takes the first piece, shows its first photo before the
  others are read, and hands the job to the worker.
- **With a `keeper`** (`run-keeper.ts`) it first looks for a run of an earlier visit. One
  that is there is shown at its first photo's place, and nothing starts on the graphics
  card by itself, not even the early programs: the card may be what the page died of.
  - `resume()` ("Go on") notes the try, then hands the worker the stored job, photos and
    splat. The recording is not read. The run keeps its own switches; only `beside=ar` is
    this visit's.
  - `goodEnough()` ends such a run as it is, without the worker.
  - `open()` lets it go; on the disk it stays until the new run has a splat.
  - The log is one log: the stored one, a line with the date and the step it came back
    at, and what follows.
  - One that cannot be shown stays on the disk, and the start page says so.
- **Stored are** the start as the worker gets it, then each splat once the picture showed
  it, as often as the keeper takes it; at once at Pause, when the page is hidden, at a
  failure and at the end. `saved()` ends that. Without a `keeper` nothing is stored.
- What can be saved is the newest splat the picture showed, from the first renewal on,
  and at the end the scored one. During AR nothing is shown; the newest splat is shown,
  and can be saved, once the camera is gone.
- Pause, Continue and Good enough reach the worker and the log only where the state
  takes them.
- The time left is read from the steps, over time that leaves out Pause and the finger's
  rests; while the photos are lined up, over all time. None with `beside=ar`, whose run
  has no end of its own.
- With `place` (`piece-positions.ts`) it trains on corrected positions: those of the
  recording, those kept in the browser, or calculated before the training starts. Only
  the calculation shows its stage. Where all fail the recorded ones are used, and the
  log says why. Without `place` nothing stored is looked at.
- `files()` gives the splat alone for an editor (`forEditor`, `../splat-view/editor-frame.ts`),
  as PLY and as SPZ (`toSpz`); the splat in the zip is not turned. **A save never fails
  because of the SPZ:** where none can be made, `spz` is null, `pack()` takes the PLY, and
  the log says why. Each of the two SPZs is made once per splat.
- `pack()` always adds `poses.json`, the cameras of the photos the worker got.
- `pack()` adds the positions as `photo-positions/1.json` when the splat was trained
  on corrected ones.
- A failure, a lost picture among them, ends the worker, and so does the end of the run:
  the card's memory goes back.

`startAr(request)` needs the switch, support and training. It releases a pending draw
once and acknowledges new splats immediately, retaining only the newest. A failure ends
the session.

## Tests

`live-return.test.ts`: a run that came back, on a storage in memory. `live-run.test.ts`: a lost picture, before and while there is a recording, what is saved
after a failure and at the end, the three taps, the time left, the course from the file
to the worker, the SPZ and its fallback, the poses, stored positions giving the same job without the stage, what goes into
the package, and the AR course. The rules it uses are tested in `live-slice`,
`live-trainer` and `live-package`; the whole in the browser run.
