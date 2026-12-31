# live-opening.ts

## Purpose

What a chosen or dropped file opens on the live page: a recording goes to the run, a saved splat
takes the picture. It also walks through the finished pieces of a run.

## Public API

- `createLiveOpening(deps) -> { choose(file, its?), play(), slideTo(metres), again(), leave(),
dispose() }`.
  - `choose(file)` does nothing where no file can be opened now (`canOpen`). Where only a look for an
    earlier splat stands in the way, it waits for that and asks again: closing the file dialog can
    start such a look just before the file arrives. Never rejects for a
    bad file: the store has the refusal, or the viewer's state the trouble.
    - `its` says that the file is a scan of this phone. It may also follow a run that is saved
      whole, or one whose save is unproven (`canTakeScan`). `its.may()` is asked once everything is loaded and the second look for an earlier
      run is over; false leaves the scan unopened.
  - `play()` and `slideTo(metres)` are the line of the walk's; both lead back to the walk.
  - `again()` makes a lost picture anew at the same place.
  - `leave()` goes back to the start page or the run, or from the pieces of a run to its own picture;
    false where neither is open.

## Invariants & assumptions

- **A run that was never saved is not lost by looking at a saved splat.** The run only gives its
  view away (`stepAside`) and gets it back; nothing it stored is touched, and its state stays.
  A refused file changes nothing of it either. A recording chosen while such a run is out of the
  picture (behind a saved splat, left by another tab, or found only after the choice) is not opened: the run comes into the
  picture, whose card says what another recording does, and the next choice opens it.
- **The pieces of a run have the picture only once somebody touches the line.** Until then the
  newest splat stays, and nothing is loaded for a line nobody uses. When the run goes on, the
  picture and its memory go back to it at once.
- When another piece is over while somebody walks ("Good enough" of a run that came back), the
  run's own picture comes back, and the line goes on at the same place, with that piece.
- While the run is only paused at most 2 pieces are held, because the trainer keeps its memory.
- Where the pieces cannot be shown the run's own picture comes back, and the line goes on at the
  same place at the next tap.
- The pieces are those Save would write, from the page's memory: nothing is read from the storage.
- There is one picture at a time: a phone has no room for two graphics contexts.
- What makes splats is loaded for a recording only (`make`). It looks into the storage once more:
  a run that another tab left meanwhile is shown, and the recording not opened.
- The graphics card for training is asked about only for a recording.
- The log of a saved splat begins anew; after leaving it stands behind that of the run, so
  that "Copy log" has both.
- Fingers are the run view's own or this module's, never both on one picture.

## Example

See `live-main.ts`.

## Tests

`live-opening.test.ts` (the real page, run and storage), `playwright-tests/splat-open-saved.spec.js`.
