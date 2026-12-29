# live-run.ts

## Purpose

One run, from the chosen file to its end.

## Public API

- `createLiveRun(deps) -> { open(file), pause(), goOn(), goodEnough(), startAr(request),
pack(), files(), pictureLost(), dispose() }`. `pack()` and `files()` are null before the
  first renewal.

## Invariants & assumptions

- Takes the file into memory (`file-in-memory.ts`) and reads only that copy.
- Reads the recording, takes the first piece, shows its first photo before the
  others are read, and hands the job to the worker.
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

`live-run.test.ts`: a lost picture, before and while there is a recording, what is saved
after a failure and at the end, the three taps, the time left, the course from the file
to the worker, the SPZ and its fallback, the poses, stored positions giving the same job without the stage, what goes into
the package, and the AR course. The rules it uses are tested in `live-slice`,
`live-trainer` and `live-package`; the whole in the browser run.
