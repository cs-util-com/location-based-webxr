# live-run.ts

## Purpose

One run, from the chosen file to the end of its last piece, or from where an earlier visit
left it.

## Public API

- `createLiveRun(deps) -> { open(file, scan?), lookAgain(), choose(pieces), name(), resume(), pause(), goOn(), goodEnough(),
sharpen(), switchSplat(), hidden(), saved(), startAr(request), pack(), files(), stepAside(), comeForward(), pictureLost(),
dispose() }`. `scan` is the id of the scan of this phone the file is of; it is
  stored with the run. `lookAgain()` looks once more for a run that another tab had or left. `stepAside()` gives the picture away: the view goes, the run stays as it is.
  `comeForward()` makes the view anew with the newest splat and never rejects; a piece that has yet
  to begin brings its own. `walk()` is all that can be saved now as an opened package, null while
  nothing can. `pack()` is null while there is nothing to
  save, `files()` until the run is over.

## Invariants & assumptions

- Takes the file into memory (`file-in-memory.ts`) and reads only that copy.
- Reads the recording and shows the first piece's first photo before the others are read. A
  walk of one piece goes on by itself. One of several waits for `choose("all" | "first")`, and
  until then nothing is calculated: no positions, no training.
- **The pieces have their turn one after the other,** each with its own whole plan, positions,
  photos and score.
  - **Never two trainers:** a worker is ended before the next one is made, and a word of one
    that was let go is not heard. An early worker that stopped before it had a piece is
    replaced and costs none.
  - The next piece begins once the finished splat was in the picture, so not under a moving
    finger, and not while the run is paused.
  - **A piece that fails is left out:** too large for the card, photos that cannot be read, no
    memory. One that had a splat to show ends with it, without a score. The others go on. The
    only piece of a run, a lost picture and a failure during AR end the run instead.
  - **What would meet every piece ends the run too,** with all that is stored left for a
    reload: a trainer whose script does not load (each piece has a new worker, an hour after
    the page came), a card that is gone, a stored recording that gives no answer or is refused (it was read before it was stored). Taken as the
    piece's fault it would write off one after the other. A piece at which the run stopped
    twice before is left out all the same, so that it cannot bar the way to the others.
  - The recording stays in memory, or where it lies, until the last piece was begun.
- **The view goes on to the next piece;** finished ones do not stay in it. How many splats a
  phone can draw beside a trainer was not measured, and each takes about 38 MB on the page and
  as much on the card.
- **With a `keeper`** (`run-keeper.ts`) it first looks for a run of an earlier visit. One
  that is there is shown at its first photo's place, and nothing starts on the graphics
  card by itself, not even the early programs: the card may be what the page died of.
  - `resume()` ("Go on") notes the try, then hands the worker the stored job, photos and
    splat. The recording is not read for that. The run keeps its own switches and number of
    steps, for the pieces after it too; only `beside=ar`, and whether positions are corrected,
    are this visit's.
  - The pieces that were not begun are made from the stored recording, read and cut again. If
    it is not cut as it was, or was never stored, they are left out.
  - `goodEnough()` ends such a piece as it is, without the worker, and goes on with the next.
  - `open()` lets it go; on the disk it stays until the new run has a splat.
  - The log is one log: the stored one, a line with the date and the step it came back
    at, and what follows.
  - One that cannot be shown stays on the disk, and the start page says so.
- **Stored are** the start as the worker gets it, then each splat once the picture showed
  it, as often as the keeper takes it; at once at Pause, when the page is hidden, at a
  failure and at the end of each piece. `saved()` ends that, but it does nothing while
  pieces are still to be made: after a save from the pause, or after a stop. For a run of a scan it calls `scanDone(scan)` first:
  a crash in between leaves the run, which can be saved again. **Of two splats a save takes the shown one:** while
  the other is in no file, `saved()` only notes which one is (`savedOne`), and the stored run, the photos and
  the scan stay. What is in a file is asked of the store alone (`unsaved`), so what the card says and what is let
  go of are one answer. It does not call it where the file has
  fewer splats than the walk has pieces ("Only the first", or a piece that was left out). Without a `keeper` nothing is stored.
- **`sharpen()` goes on with a finished splat** in a plan twice as long (`run-plan.ts`), with the
  same photos and positions, in a new worker. It is offered with its minutes at the first run's own
  speed, the renewals of the picture counted in. While splats are still moved the countdown never
  goes below that price: the steps get slower on the way.
  - **The first splat is kept as its finished file,** in memory and on the disk (`run-keeper.ts`),
    never as a second trainer: 248 bytes a splat, so 62 MB for 250,000. The longer run's newest
    splat is held in the same way, so there are three such files at most while it works, with the
    one that is on its way.
  - Whatever ends it early (a failure, a lost picture, no card) turns the page back to the first
    splat. A picture of it that arrives after its end changes nothing.
  - A lost picture takes neither of two finished splats: both can still be turned to and saved.
  - At its end both are there; `switchSplat()` turns the picture, and with it what `pack()` and
    `files()` give. The log has both scores.
  - At its end the longer splat stays in the picture only if its score is higher than the first one's; else the
    first one comes back into it. A run that comes back with both over shows the one that is in no file yet,
    else the better one.
  - Ended early or failed, it can go on from its newest splat. Its steps do not count for the
    device's pace.
  - A longer run that came back shows its newest splat. **Where one of the two cannot be shown, the other one is,**
    and both can still be reached and saved. So it is at the end of the longer run, too.
  - A sharper splat that the storage names and does not give is logged and told; `saved()` then notes the first one
    as saved and lets go of nothing. Only a new longer run's first splat or another recording's takes its place.
  - **Not offered:** while the first splat is only in memory, for several pieces (the photos of those that are over are let go, and the
    recording leaves the storage once all were begun), with `beside=ar`, without a card, and where the photos are gone: after the
    whole save of a run that came back, and for a finished run stored by an older version of the page.
- What can be saved are the finished pieces, while the run is held; and once it is over also
  the newest splat the picture showed of the piece in progress. During AR nothing is shown; the newest splat is shown,
  and can be saved, once the camera is gone.
- Pause, Continue and Good enough reach the worker and the log only where the state
  takes them.
- The time left of one piece is read from the steps, over time that leaves out Pause and the
  finger's rests; while the photos are lined up, over all time. Of several pieces it is that of
  the whole walk (`walk-time.ts`), and each piece's times are kept for the next walk, but for
  one during which the page was out of sight: it may have been held for hours. None
  with `beside=ar`, whose run has no end of its own.
- With `place` (`piece-positions.ts`) it trains on corrected positions: those of the
  recording, those kept in the browser, or calculated before the training starts. Only
  the calculation shows its stage. Where all fail the recorded ones are used, and the
  log says why. Without `place` nothing stored is looked at.
- **The lines measured in a piece** are worked out once its photos' positions are settled
  (`../splat-trainer/piece-measurements.ts`) and are part of its `source`: stored with the run
  and saved with the splat. The view gets them then, and again when a run comes back or the picture
  is given back; never those of a piece it does not stand at. With "Only the first" the lines
  of the other pieces are not in the file, as their splats are not.
- `files()` and `pack()`: `live-files.ts`. `pack()` always adds `poses.json`, the cameras of the
  photos the worker got, and the positions as `photo-positions/1.json` when a splat was
  trained on corrected ones.
- A failure, a lost picture among them, ends the worker, and so does the end of the run:
  the card's memory goes back.

`startAr(request)` needs the switch, support and training. It releases a pending draw
once and acknowledges new splats immediately, retaining only the newest. A failure ends
the session.

## Tests

`live-sharper.test.ts`: a finished splat that is made sharper, each way it can go wrong, and a reload in between.
`live-walk.test.ts`: several pieces, on a storage in memory: the question, their turns, a
failed one, the measured lines of each, a fault that is no piece's, Save now, a crash in and between them, a full storage, the time, the export.
`live-of-scan.test.ts`: the run of a scan, and that only a whole save lets it go. `live-return.test.ts`: a run of one piece that came back. `live-run.test.ts`: a lost picture, before and while there is a recording, what is saved
after a failure and at the end, the three taps, the time left, the course from the file
to the worker, the SPZ and its fallback, the poses, stored positions giving the same job without the stage, the measured lines on corrected positions, what goes into
the package, and the AR course. The rules it uses are tested in `live-slice`,
`live-trainer` and `live-package`; the whole in the browser run.
