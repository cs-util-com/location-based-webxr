# creator-finish.ts

## Purpose

The creator's Finish: the open tour rebuilt in the browser (DEC-N6) with
the measured level, the manifest and the photos, a listed tour's series
continued, the walk left out unless kept, and what the written zip changes
on the page; plus the keep-the-walk switch. Split out of
`creator-setup.ts` unchanged; it is to write every code of the book, not
only the one in hand.

Since M6 E0 the page-free rules below - the manifest with the edits, the
title, the files written and removed, the series successor, the newest
bytes as input, the session's budget - run in `finish-rebuild.ts`
(`rebuildFinishedTour`), shared with the desktop editor; since the
Finish moved into the store it reaches them through the open's save
handle (`tour-document-save.ts`), the one the desktop's Save uses; since E0b also
the bookkeeping after a write (`pendingAfterRebuild`). The walk's camera
captures are debug data: no open bakes them and no Finish writes them.
This file keeps the page: readiness, the settle, progress, the
re-checks of `ctx.session`, what the written zip changes on the page, and
the hand-off. The rules are described here as the Finish's behaviour; the
module's sidecar states them as its contract.

## Public API

- `wireCreatorFinish({ ctx, arStore, arController, wizard, codes, dom, measuring, settle, handoff, previews, draft, sessionLive, render }): CreatorFinish`
  - `dom` (`CreatorFinishDom`): `finishButton` (whose click this module
    handles), `keepScanRow`, `keepScanInput`, `finishStatus`,
    `downloadButton`, `finishBlock`.
  - A Finish that wrote the zip saves it by itself once its block is on
    the page (`handoff.save(notes)`; the 2026-10-08 field test, F4; owner
    decision D-F4a), with its result sentences as the notes that stay on
    the line under the save's status, and brings that line into view. The
    status reads `savingTour` until the save settles.
  - With an AR session running (a new one began during the rebuild, or
    ending the session failed) the zip is offered on the button instead
    (`handoff.offer`): no download inside AR (F4 milestone review #6).
  - A Finish's start calls `handoff.finishStarted()`: a "did you upload
    it?" question left from the previous Finish's file goes, so its yes is
    never read as this Finish's (F19 review #2). The rebuilt zip carries
    its `written` tour.json, which a yes notes.
  - Each Finish that made its zip tells `debugSave` (`creator-debug-save.ts`,
    debug-captures plan M2) of it: the bytes it read (`FinishedTour.source`,
    kept from the first Finish of the open tour), whether it left the walk
    out, and the bundle's identity (the written tour's id among it, r901
    review #2) - so the Done step offers "Save the debug data", also when
    a later step of the Finish fails.
  - A Finish that fails AFTER making its zip still hands that zip over the
    same way (review #1); an earlier Finish's zip stays saveable from the
    button. The button is disabled while a Finish runs, so a tap cannot
    save the previous zip just before the new one (review #5).
  - The Finish settles a visit still running FIRST
    (`settle.settleVisit("finish")`), and forgets that settle again when
    no zip was written, or an error came between the zip and the session's
    end (`settle.unsettle`): the visit goes on then, and what is placed
    after it is settled at its end. A Finish that goes through ends the
    session. Nothing can be placed in that visit afterwards, also when the
    browser refuses to end it: the AR controller is no longer running
    (`enable-gps-ar.ts` `disable`), and placing needs that. A settle that
    throws is said (`creator-settle.ts`) and logged here, and no Finish
    starts: its zip would carry uncorrected positions. `start` answers
    false, so the creator's Done ends the session, whose end settles again.
    **Known limit:** after an error between the zip and the session's end,
    the visit's end also mints a code measured in this visit again, perhaps
    through another alignment, while the items the zip holds keep the
    Finish's positions. That code can then be out of step with them by the
    drift between the two. What such a code should count as (measured here
    and minted anew, or stored and only corrected through) is not decided.
- `CreatorFinish.start()` - start a Finish now if `canStart()`; whether
  one started. The panel's Finish button and the creator's Done in AR
  (polish round M3, Q-Done, through `creator-setup.ts`'s `finishNow`)
  share it. When a finish ends, `deps.renderArEntry` re-renders the AR
  button (it reads "Saving…" / "Close AR" from the finish).
- `deps.beforeStart` (optional) - runs first in `start()`, before the
  readiness is read: the page commits what is still in a field (the tour
  name, whose "change" a tap may not fire; the r880 milestone review
  LOW-3), so a name that is the only change still has its Finish.
- `CreatorFinish.noteAtEnd()` - the placement note that stood when the
  last Finish ended, or null: the readout puts it after the Finish's
  error, and a note made since before it.
- `CreatorFinish.readiness()` / `canStart()` - whether a Finish could run
  (the readout's hint), and whether a tap starts one now: ready, no
  measurement in flight, none running. The ONE rule the button's state and
  the click both read (M2 review #2; M4 changes readiness, and two copies
  could disagree).
- `CreatorFinish.renderKeepScan()` - the keep-the-walk switch: shown on the
  page only, for a tour whose manifest settled and that carries entries a
  visitor never reads (counted once per tour and manifest), never while a
  rebuilt file waits.

## Invariants & assumptions

- **The Finish's status is the tour document's save status** (read
  through `finish-status.ts`): the Finish holds the page's save slot
  while it runs (`finishClaimed` at the tap, `finishReleased` at its end,
  just before the save's `saveEnded`), reports its progress into `save.progress`
  (`finishProgressed`: the opened file's size, then the rebuilt entries,
  let through only when their whole percent changes - `createProgressGate`,
  so at most 101 rebuilding dispatches per Finish whatever the entry
  count, the last at 100 %: every dispatch calls every store subscriber,
  and the readout re-renders on each), and its failure is `save.error`, labelled by the selector.
  The failure is released with the slot only for the tour the Finish
  began on, and the claim of the next Finish puts it away.
- **The Finish is one save of the tour document** (`tour-document-save.ts`):
  `queued` runs it at once, inside the tap's dispatch (the page's save
  slot is already claimed, so none of this open runs), so the snapshot
  (`snapshot()`: the entries with their kept pictures, the deletions,
  `manifestNow`, the frames, and what the undo history still names) is
  the document at the tap; a pin placed while the file is rebuilt waits
  for the next Finish. `rebuild` takes the code levels, the progress
  callback and the stop check (`ctx.session === current`; a stopped
  rebuild throws, and a Finish of a tour switched away says nothing);
  `land` makes the file the handle's newest bytes and the document's
  written tour, and `ctx.tourDocument.saveLanded(written)` drops what went
  with it. The phone's own steps - the AR session's end, the completion
  step, the hand-over - run inside the save, so an undo stays refused
  (`canStep`) until they are done; the save then ends with the failure
  said (`saveEnded`'s error). The handle is the open's: made at its
  first Finish (`ctx.saves`, for the generation the document holds),
  kept for the next Finish and the save button, dropped when the tour
  closes (`archive-open.ts`). Only the Blob stays outside the store.
- **A delivered save is named in the save status, unless the Finish
  failed** (`creator-handoff.ts`): the hand-over marks the handle's
  newest bytes delivered (the leave guard reads it) and dispatches
  `saveDelivered` only while `save.error` is null, so a Finish that failed
  after making its file keeps its failure said when that file is saved.

- **The tour's title** (polish round M4a; W2 of the tour editor plan
  2026-10-17-1816) is the tour document's: step 3's "Tour name" field
  renames the tour (`renameTour`, `tour-name-field.ts`; checked as the
  desktop checks it - at most 80 characters, counted as a reader counts
  them - and trimmed), so the Finish writes it with the document's other
  changes (`manifestNow` applies the details); an emptied name removes
  it; a name never typed keeps the title the tour had. A rename alone is
  work (`hasWork`: `tourChanged`). The visitor's start page (V4) leads
  with it.

- **Finish** (`finishReadiness`): needs something to write (`hasWork`,
  code book plan M4d: a code the book would write, a changed or deleted
  object, or in AR a code in hand), an open tour AND
  a settled manifest load (pending or broken refuses, with the reason:
  finishing would overwrite a placement it could not read, M3 review #5);
  runs once at a time (`finishRunning`, the page's save slot). A **desk edit** (no AR visit, no
  code in hand, §9 D4) finishes too: it writes the objects and no level
  entry, so the hosted level files are kept byte for byte, and the
  finished log's `levelId` is null. While it runs the panel shows
  its progress with priority over the measuring readout, and a failure
  stays on the line until the next tap that starts a Finish
  (`finishProgressLine`, `finishErrorLine`; store dispatches used to
  erase both). A tap that starts none leaves it. Off AR the button stays
  the retry only while a Finish could start (`readiness() === "ready"`):
  after a failure that came after the zip was written, nothing is left to
  write, so the button hides and the failure line stays until a change
  makes a Finish possible again and its tap starts it. The
  continuation re-checks `ctx.session` after every await and ends the AR
  session only if it is still the one it started in
  (`ctx.arSessionGeneration`). An existing level for the same id (also in
  the tolerated wrapped shape) is replaced in place, never duplicated.
  The size note next to the button says what the rebuild will copy. Entries: each level the code
  book says changed (`creator-codes.ts` `toWrite()`, captured after the
  settle; since M4c-1 - a code the zip already holds unchanged is not
  written again) at `qrLevelEntryName(id)` and `tour.json` from the page's tour document
  (`ctx.tourDocument`, `creator-document.ts`: what the zip already carried,
  so a re-measure never drops placed content, or an empty manifest), plus each placed photo's bytes under
  `session.manifestWrap` (the session's own prefix, never re-derived).
  The input is the **newest bytes for this tour**: the save handle's
  `newest()` when a previous finish produced one, else `session.readWholeArchive()` (the
  warmed copy, else range slices). The hosted archive is untrusted, so its
  rebuild inflates under the session's own budget (`session.budget`, K0
  milestone review R1) and a deflate bomb fails the Finish with the cap's
  sentence; a previous Finish's zip is this page's own stored output and
  gets the rebuild's default budget. What an undo after the Finish may still show is kept: the assets the history names (`keepAssets`, `historyAssetIds`) and the read-along entries it names (`keepEntries`, `historyTimingEntries`), so a timing no narration names is removed but an undone text keeps its own. The write is the document's:
  `saveStarted` once the save starts, right after the snapshot (nothing
  runs between them; an undo waits while it runs),
  `saved` when the zip is built (`land`), `saveEnded` in every outcome. On success
  the file is the handle's newest bytes, the document's written tour **advances to what
  was just written** (`saved`), and
  the written work leaves the page's entries (`saved`), the AR session is ended through the
  controller (the framework's session-end path runs the app teardown) and
  the wizard opens step 6, "done" (polish round M2, B9: a completion step
  of its own), and its finish block is revealed - AFTER the `disable()`, so it cannot
  appear over a session that is still compositing; on failure the reason
  stays in the panel and the button re-enables.
  - **Why the chaining and the advance go together** (PR #435 review):
    finishing ends the AR session but does NOT close the tour, so a
    creator can measure again, place more and finish again. Leaving the
    manifest at its pre-finish value silently dropped the first batch;
    advancing it while still rebuilding from the hosted zip would write a
    manifest naming photos the archive does not contain. Both halves are
    needed, and the e2e finishes twice in one open tour to hold them.
- **The rebuilt zip is named after the hosted file** -
  `finishedFileName` (`finish-rebuild.ts`, shared with the desktop editor):
  `session.hostedFileName()`, else `archiveFileName(url)` - because Drive
  offers "Replace" only for the same name (Drive replace plan §2
  decision 3).
- **The Finish replaces and filters** (`applyObjectChanges`), removes
  the file of every asset the write dropped (a deleted photo's own only
  when no other picture still names its image; B2a review 2), drops `manifest.sig.json` (a signature over the
  old list cannot cover the files this Finish rewrites: the output is an
  honest unsigned tour until K2 re-signs on export) and, for a LISTED
  tour, writes `manifest.json` again as the series' next version
  (`successorManifest`, K1 milestone review R7: the same series id, the
  next version, the hash of every file the zip holds - the kept ones from
  the list the input carries, the written ones hashed at the Finish; a
  second Finish starts from the list the first one wrote, kept in
  the handle's newest bytes, `signedManifest`). Dropping it, as K1 first did, dropped
  the series id's only home. A phone that knew the signed tour still
  warns that this copy is not signed. A NEW level file of a listed tour
  is written inside the tour's folder (`manifestWrap`), where its list
  can name it (a root `qr/` beside a wrapped list would be unlisted).
  Afterwards the document (`saved`) drops from the page's entries only
  what the zip carries WITH THE SAME CONTENT, and clears the applied
  deletions. The draft's tombstones stay until the hosted zip lacks the
  ids, the same proof the objects wait for.
- **The Finish writes no debug camera captures**: the format no longer
  has the field (an earlier file's `captureSpots` is ignored by the
  reader), so `tour.json` carries none; the Finish replays nothing and
  assigns nothing.
- **The published copy leaves the creator's walk out** (scan-pass plan
  S1, S-D10): unless the creator ticks "Keep the debug data in the tour
  file" (`keepScanRow` / `keepScanInput`, on the page BEFORE AR since UI
  round 1, U2 - hidden in a session, since the Finish there reads it -,
  shown only for a tour that carries a walk, counted once per tour and
  manifest), the Finish removes
  `scanEntryNames` of the manifest it writes (`tour-read-set.ts`): the
  action stream, `session.json` and every recorded frame.
  A file the recording did not write (a README, credits) always stays.
  **The switch starts UNTICKED** (M2 of the debug-captures plan, E2; set
  once per open in `renderKeepScan`, keyed on the open's `TourSession`,
  so a later render never undoes the creator's tick, and set while the
  row is hidden too): the walk is saved apart from the tour. (In M1 it
  started ticked whenever the file carried a walk, and before that only
  when the open's bake could not place the recorded photos.) The tick is
  cleared with the Finish step when the tour closes (review #9), and the
  next open sets its own default.
  The ready line then says so (`FINISH_LABELS.scanLeftOut`), because the
  hosted file may be the creator's only copy of the walk.
- The finish's append is **id-deduplicating**, because the serializer
  rejects duplicates: one already-hosted object would otherwise make every
  finish throw for as long as the draft was restored, with no escape inside
  the app.
- Every entry and deletion the page had as the write landed is reported to
  the draft (`draft.finished`): what this file has of them is this device's
  own, so a creator who uploads it from this tab is not told that an edit
  made since, or while the file was built, was replaced by a newer one.

## Tests

Composed, through `wireCreatorSetup`: `creator-finish.test.ts` (what the
rebuilt zip holds, the budget, the listed series, no debug camera
capture written (also none a `tour.json` carried) and nothing replayed at
the Finish, the walk left out, the switch's default per open - unticked,
and the walk left out, for a file that carries one; an untick surviving the Finish's render - the save guard's inputs, a finished photo's bytes) and the e2e
finish specs; the entry list itself in `finish-entries.test.ts`. The
sampled mutants of the region "finish"
(`scripts/fixtures/creator-setup.mutants.json`) are killed.
