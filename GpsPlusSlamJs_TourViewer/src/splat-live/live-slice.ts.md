# live-slice.ts

## Purpose

The live page's state and rules.

## Public API

- `liveReducer`, `liveActions`, `LiveState`, `Refusal`.
- `progressOf(state)` - 0 to 1 for the ring. Of a piece a fifth is for the preparation, the
  rest for the plan; several pieces share it evenly. Only of a run of one piece the finish has
  the ring to itself.
- `preparedOf(state)` - 0 to 1 of what comes before the piece's first step.
- `nextPiece(state)` - the number of the next piece to make, null once all are over.
- `canSave(state)`, `isOver(state)`, `busyAr(state)`, `canTrain(state)` (no graphics card was refused),
  `canReplace(state)` (another recording may take the place of a run that came back),
  `canStartNext(state)` (all of the run is in a file, so a scan of this phone may follow it),
  `unsaved(state)` (the splats that are in no file for sure, the shown one first),
  `showsAtReturn(first, sharper)` (which of two splats of an earlier visit comes into the picture: the longer run's
  while it can go on, then one that alone is unsaved, else the better one),
  `isBetter(longer, first)` (a higher score on the held-out photos; never without both scores),
  `didNotPay(state)` (the longer run is over with a result and is not better),
  `canLetGo(state)` (a scan may take the run's place at a tap that says so), `canTakeScan(state)` (either),
  `canSharpen(state)` (the finished splat can be made sharper), `sharpensOnceSaved(state)` (it can be once the first
  splat is saved), `wasCutShort(state)` (the first run was ended by hand), `canSwitch(state)` (the picture can
  turn to the other one of two splats), `canOpen(state)` (a file can be chosen now), `canWalk(state)` (what is finished can be walked
  through: whenever it can be saved and has a line).

Example: `store.dispatch(liveActions.paused())`.

## Invariants & assumptions

- The course is start, reading, preparing, training, then paused and back, or from
  paused to finishing, then ended. An action out of its turn changes nothing: Good
  enough only while paused, Pause neither in the finish nor while AR starts or runs.
- **What is open:** `sortingStarted` once a file is chosen, then `sorted` with its kind or
  `turnedAway` with the reason. With `open: "saved"` no field of the run changes until
  `savedClosed`: a run that was never saved is behind it as it was.
- A file that is turned away sets only the refusal: nothing of the run changes.
- **`scan`** is the id of the scan of this phone the run is made from, null for a file the person
  chose. A refusal at the start clears it, a run that comes back brings its own.
  - Only a scan may follow a run that is over and saved whole (`sortingStarted("scan")`,
    `opening({ scan })`); an unsaved one it replaces like any recording (`canReplace`).
  - **`save: "unproven"` is no save:** the chosen file could not be written. A scan may take the
    place of such a run too, and of one with two splats of which only one is saved, also of one of this visit, but only as one that lets the splat go (`canLetGo`).
- No graphics card is no refusal at the start: a saved splat needs none.
- **The line of a run:** `walkOffered` says how long it is and keeps the place, `walkEntered` that its pieces have the
  picture, `walkLeft` that the run's own is back, where the line goes on, and whether it failed.
  Where the person is while they walk is in the viewer's state.
- **Several pieces:** `opened` says how many the walk has, `asked` puts the question (phase
  `asking`), `chosen` answers it: `goal` pieces are made. `ended` and `leftOut` close the piece
  in progress and turn to the next, or end the run; while it is paused that waits for
  Continue (`between`). A piece that stops with a splat to show is finished, one without is left
  out. A run in which no piece gave a splat has failed.
  - Each number is in `finished` or in `leftOut` once at most, and never leaves it.
  - `kept`, `step`, `enough` and the stage are the piece's in progress, new for each.
- What is finished can be saved while the run is held (`paused`, `returned`); no other tap is
  taken while that save is on its way. What it came to is news until the run goes on.
- **`returned`** is a run of an earlier visit that had stopped. It is reached only from the
  start, while no recording is chosen (`earlierRun("opening")`, then `cameBack`). `wentOn`
  leads through the preparation again; Good enough ends its piece at once and goes on with the next; another recording
  clears it. A run that was over comes back as `ended` with `back: "over"`.
- A refused graphics card does not take a run that came back away.
- No recording can be chosen while `earlier` is `looking` or `opening`: it would replace a
  splat nobody has seen. After another recording was opened it is `left`
  where the run that gave way is still stored, else `none`.
- `earlier` is what the start page tells of an earlier splat (`held`: another tab has a run), `stopped` how often the run
  stopped in a row, `unkept` that nothing of it can be stored just now, `stored`
  that the disk has confirmed a splat of this run, and that a save of all of it has not let go of it since.
- Steps that come in after a tap still count; a late one of the plan is ignored in the
  finish.
- `kept` is what can be saved of the piece in progress: it never becomes an older splat, start splats (step 0) are
  none, and it has a `result` only at the end. A failure keeps it. Once its piece is over a late
  picture does not change it.
- **Making a finished splat sharper:** `offer` is the minutes it would take, null where it cannot
  be done; `sharpened` leads through the preparation again.
  - `sharper` is null while there is one splat. Else `shows` says which of the two `kept`, `save`
    and `enough` tell of, and `other` holds the same of the other one. **The first splat is always
    one of the two, with its score.** While the longer run works it is `other`.
  - **It begins only with a first splat that is safe:** in a file, or stored with nothing unstored since
    (`stored`, not `unkept`). A longer run is the likeliest moment for the page to die.
  - The ring of that run counts from the first splat's step (`from`).
  - **At its end the longer splat is the shown one only if it is better,** else the first one stays shown;
    so a run cut short that gained nothing does not become what Save takes.
  - **`unseen`:** the sharper splat could not be put in the picture (`splatSeen`), or, while `sharper` is null,
    the storage names one that could not be read. That one counts as unsaved: nothing lets it go but another
    recording or a new longer run.
  - `firstUnseen` says the same of the first splat.
  - `sharperFailed` turns back to the first splat in phase `ended`, with the reason in `failure`;
    what the longer run had shown stays as `other`. The next save, export or switch clears it.
  - **Saved is a run only with both:** `canStartNext` and `canReplace` ask `unsaved`, not `save`. A run that came
    back with all of it noted as saved can be replaced as long as it is `stored`.
  - **`save` is the last word on a splat.** A second save that was closed, failed or is unproven counts as none:
    whoever saves again may do so because no file came, and then nothing may be let go of. The stored note of the
    first save stays, so after a reload that splat counts as saved.
  - `cameBack` takes over what was noted as saved: of a splat alone, of the first one, and of a longer run's
    newest splat, also where that run can still go on. What it makes from there on is in no file.
  - `switched` turns the picture's side once the run is over, also where it failed with both there (a lost
    picture), only while nothing is saved or exported.
  - A longer run that came back is `returned` with both; Good enough takes the first splat there.
- `export` is apart from `save`: exporting never counts as saved. While it prepares,
  offers or writes no save starts, and the other way round; a save, a newer splat and the
  end of the run close it. A kind can be chosen only while it is offered and there.
- The time left is computed outside (`time-left.ts`); only its number is here.
- Splats, worker and picture are outside the store (`live-run.ts`).

`AR_PARTS` and `PART_SECONDS` describe the five loads. `liveActions.arRequested()` needs support and training. The slice keeps the active part, clock origin, countdown and one result per measured part, including an interrupted one. `live-run.test.ts` exercises the course.

## Tests

`live-slice.test.ts`, `live-slice.property.test.ts` (any order of events, of one piece and
of several; the ring never falls; the first splat is always one of the two), `sharper-states.test.ts`
(each state of a longer run), `live-of-scan.test.ts` (the run of a scan).
