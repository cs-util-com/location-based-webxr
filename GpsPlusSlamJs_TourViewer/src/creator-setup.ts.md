# creator-setup.ts

## Purpose

The creator's AR setup (guided-setup plan M3; `author-mode.ts` until
2026-09-08): the panel inside `#ar-root` that guides the creator through
measuring the hung code (the mint gate: a stable pose AND a GPS alignment
with at least `MIN_ALIGNMENT_SAMPLES` fixes since this session started; measured on its own since UI round 1 U3, see "Automatic measuring" below), keeps the measured level in the session, and on Finish rebuilds the hosted
zip in the browser (DEC-N6) with `qr/<id>.json` and `tour.json` (the file
list from `finish-entries.ts`; the one-code slot is being replaced by
`code-book.ts`, code book refactor plan M1-M5), ends the
AR session and reveals the download at the END of step 4, where it is its
own tap (a download needs its own user gesture).

That download was step 5, and the "put it back where the old one is" copy
was step 6, until the flow rework (second testing session, F10): neither
is a setup step, they are what happens when step 4 finishes. This module
reveals `finishBlock` after a successful rebuild and `replaceHelp` once
the zip is actually saved, and `resetFinishStep` hides both again when the
tour they belong to closes.

The panel is a creator's for the whole page, but its CONTROLS are the AR
session's: on a desktop they were a row of greyed-out buttons under an "AR
not supported" button (F11). The status line is deliberately NOT gated -
it is where an entry REFUSED before any session starts (an empty printed
size) explains itself, and a gated one would leave a Start button that
does nothing and no explanation anywhere. With no session live the live
measuring readout is blank instead: "hold the phone on the printed code"
is an instruction for a situation a desktop creator is not in.

**Since the code book refactor plan's M2 split this file is the composition
root.** Each concern is its own `creator-*.ts` module with its own sidecar:
`creator-draft.ts` (the on-device draft), `creator-previews.ts` (the AR
previews), `creator-alignment-picks.ts` (the per-moment alignments),
`creator-placement.ts` (items of every kind, and photos), `creator-codes.ts` (the one
owner of the codes, M4a), `creator-measuring.ts` (the QR
pipeline, the size offer, automatic measuring), `creator-settle.ts` (the
visit settle, the visit log, the summary), `creator-finish.ts` (the rebuilt
zip) and `creator-handoff.ts` (its download, share or Drive save). What
stays here: the wiring, the readout that joins them, the save guard's
input, and the hooks, which fan out to each module's `endVisit` / `reset`.

## Crash-safe authoring and the Finish's file

The draft follows the tour document (`ctx.tourDocument.follow`, wired
once here): every change's writes go through `draft.writeObject` (the rules
are in `creator-draft.ts.md`).

The on-device draft (second testing session, F13) is `creator-draft.ts`
since the code book plan's M2 split; its sidecar holds the rules that
were here. What stays is the Finish's side:

- **A delivered file marks its content in the draft, which follows it**:
  the hand-off's `onDelivered` marks what the file carries (`draft.saved`),
  for every tour. For
  a tour opened from a FILE it then takes the draft
  to the key the delivered file opens under (`tourFileKeyOfFile`,
  `draft.follow`) - a new key only after the first save of a tour without
  an id; a link's tour keeps its link's key. A move that did not land
  (false, or a failed key) says once that no backup is kept
  (`draft.warnNoBackup`, r901 review #7), while the same tour is open.
- **The Finish's file** (what it writes, the baked photo spots, the walk
  left out, the listed series continued): `creator-finish.ts`, its rules
  in `finish-rebuild.ts` (M6 E0, shared with the desktop editor).
- **The save cannot be forgotten** (UI round 1, U2, `finish-guard.ts`):
  after a Finish the save button is scrolled into view and focused; on a
  phone, Finish steps aside while the rebuilt file waits for its save
  (`hideFinishForResult`); after AR ends without a Finish (the back
  gesture), Finish reads "Finish and save your changes"; a delivered save
  marks the save handle's newest bytes delivered (`ctx.saves`); `leaveNeedsConfirm()` and `leaveQuestion()` (exported) are what `main.ts` asks before another tour or leaving the page. A failed Finish reveals a file it already made, and the keep-the-walk switch hides while a rebuilt file waits (the next Finish rebuilds from it).

## Public API

- `wireCreatorSetup({ ctx, mode, arStore, arController, seams, wizard, dom, openDraftStore?, codeTour?, summary?, host?, onCodesChanged?, codeVotes?, previewDrawings? }): CreatorSetup`
  - `previewDrawings` - the previews' world door and stands, handed to
    `creator-previews.ts`; the page's own unless a node test injects
    them (node has no canvas: `authoring-settle.test.ts` draws a pin as a
    node named by its caption).
  - `codeVotes(options)` (optional) - the viewer placement's
    `storedCodeVotes`, handed to the measuring module: a code the tour
    stores votes in a visit without GPS (`creator-measuring.ts`).
  - `onCodesChanged` - the set of codes changed (`creator-codes.ts`'s
    `onIdsChanged`): `main.ts` re-presents the print step's codes (F16).
  - `host()` - the host chosen in step 1, handed to the hand-off for step
    6's replace steps (polish round M2).
  - `beforeFinish()` (optional) - handed to the Finish as its
    `beforeStart`: `main.ts` commits the tour name field there.
  - `renameTour(name)` (returned) - step 3's name field renames the tour
    document (`CreatorDocument.rename`): null when taken or the same,
    else the refusal in words; a draft write that did not land is said
    once (`warnNoBackup`).
  - `openDraftStore(key)` resolves this tour's draft namespace, or
    `undefined` where there is no persistence. Injected so the unit tests
    and the e2e can supply one without OPFS; `main.ts` passes
    `draft-store-root.ts`'s `openDraftStore(navigator, key)`. The object
    list's four draft writes are `draft-actions.ts`'s `draftObjectWrites`
    over the creator draft (M6 E2c).
  - `CreatorSetupDom { panel; controls; finishBlock; replaceHelp; replaceHelpGeneric; replaceHelpDrive; sizeInput; printPanel; status; finishButton; keepScanRow; keepScanInput; finishStatus; downloadButton; addButton; addLabel?; pinLabel; pinLabelCount?; pinDescription?; pinDescriptionCount?; pinSave; pinCancel; photoButton; newStationButton?; undoButton?; undoLabel?; draftOffer; draftOfferText; draftRestore; draftDismiss; draftDiscard; sizeOffer; sizeOfferText; sizeOfferUse; sizeOfferKeep; objectList; stationLine?; }`
    - `objectList` (authoring plan 2026-09-28-0953 §3.4, M4) - the
      `object-list.ts` view (`bind`, `render`); `main.ts` builds it over
      `#object-list` inside the panel.
    - `stationLine` (optional) - the open station's line,
      `#creator-station` just above the chips, with its words and its button
      (`creator-stations.ts`); a tap selects that station and opens the sheet
      about it. Absent (node tests), a detached stand-in.
    - `newStationButton` (optional) -
      "New station here", `#setup-new-station` after "Take a photo";
      handled by `creator-placement.ts`; absent (node tests), no chip.
    - `undoButton`, `undoLabel` (optional) - the
      strip's persistent Undo, `#setup-undo` first in `#setup-controls`,
      and its label; wired by `creator-undo.ts` (offers from the object
      editing's delete and the settle's automatic code change; rendered
      with the readout, reset with the tour; the last settle's offer is
      withdrawn when a failed Finish forgets that settle, and its undo
      says the next Finish saves it once a Finish wrote the change);
      absent (node tests), a detached stand-in.
  - `arEdit` (optional) - what edits the selection in AR
    (`creator-ar-edit.ts`): the sheet of an item or a station, and the
    fingers' layer over an item. The loader of their code, the overlay they
    stand in (`#ar-root`), the outcome's line and Undo the sheet holds while
    open, and the page's address (`search`), which may set the gestures'
    numbers.
    The code is loaded ahead when a creator's tour opened on a device with
    AR, at each visit's start and with each item tapped. Absent (node tests), "Edit"
    opens nothing.
  - `arSessionLive(status)` - whether the controller's status means a
    session is up (`starting` / `running` / `stopping`). Exported because
    `main.ts` hands the same predicate to the wizard, which must not
    collapse step 4 while it is true.
    - `panel`, `status`, `controls`, `finishButton` live inside `#ar-root` (the DOM overlay); `finishBlock`, `finishStatus`,
      `downloadButton` and `replaceHelp` sit at the end of step 4 but
      OUTSIDE `#ar-root` - the download is tapped after the session ends,
      so putting it over the camera would promise otherwise.
  - `CreatorSetup` members: `codes` (the one owner of the codes,
    `creator-codes.ts`; the composed tests read and write the code in hand
    through it), `renderAuthorReadout`, `startAuthorPipeline`,
    `creatorCanStartOnCodes` (a creator, and the tour stores a code that
    can line a visit up: `ar-entry.ts` may then start without location),
    `resetFinishStep` (a tour closed: the code module's `reset` runs first,
    so nothing reset after it reads the closing tour's codes), `presentDraftForTour` (a tour
    opened AND its manifest settled - what to offer is measured against that
    manifest, so it cannot be asked earlier), `beginAuthorVisit`,
    `endAuthorVisit` (the item's sheet closed first, so that what is being
    typed in it is settled and saved too, and the fingers let go, unwritten; the settle, then the end of every
    module's visit, also when the settle throws; it also ends the stations' line and ring,
    and disarms "New station here": the chip is the session's),
    `tickStations` (every camera frame in a creator's session: the
    previews' world parts (`creator-previews.ts` `tick`, with the editing
    selection), and the open
    station's line and ring through `creator-stations.ts` (judged where
    the reticle points while it is visible, else at the creator), which reads the
    working copy through the Finish's own writer and keeps no state of its
    own; a visitor's page does nothing),
    `tickGestures(dtS)` (every frame of a creator's session: the fingers on
    the selected item), `finishNow` (the creator's
    Done in AR starts a Finish through `CreatorFinish.start`, or, while a
    code is being measured, keeps the session, LEADS the status with "the
    tour saves as soon as it is measured" (first, so AR's two-line clamp
    shows it; the document's `save.finishWaits`, which every render
    reads, so the re-render after Done keeps it, cleared when the
    measurement lands, at the visit's end and at the tour's close), and starts the Finish itself when that measurement lands
    (`measuringSettled`, the measuring's render) - PR #598 review, #599
    review / F17, r837 review #1, #2, #6; in a session
    the panel's Finish is hidden, and comes back as the retry after a
    failed finish, off while a code is measured, since a Finish waits for
    that; both close the sheet first, and over a typed text that
    was refused, also one left behind in a closed sheet or not saved in a new
    pin's form, they keep the session once and say so), and `selectInView` (a tap in AR - an XR select
    the overlay did not cancel - selects the object the `pickObjectInView`
    seam names among the rendered previews for the tap's target ray, or
    the screen centre when it is null; or clears the selection on a miss;
    polish round M3: the selected object wears a ring in the scene,
    `selection-mark.ts`, re-applied on every readout render, but not while
    the fingers' layer draws its own, and the place buttons step aside while
    it is selected; while a finger holds the item the panel's
    `data-held` fades its controls),
    `gestures` (`CreatorGestures`: what the fingers' edits in AR read and
    write. `drawn(id)`, `refuses` and `editPose` are the host of
    `ar-edit/ar-gesture-write.ts`, by the types of `ar-gesture-host.ts`; `changed`, `pictureKept` and
    `offerUndo` are what `ar-edit/ar-edit-commands.ts` takes. `drawn` is
    null outside a session and for an item that is gone;
    `surfaceAt(ndc)` is the scanned mesh under a screen point in the
    gestures' coordinates, for `ar-edit/ar-ground.ts`),
    and `measuredCodeIds()` (code book plan M4d: every code the book holds,
    for the print panel's reprint warning).
  - `CreatorSetup.renderAuthorReadout()` - the measuring readout
    (`authorStatusLine`) joined with the setup hint once measured
    (`setupHint`); a persistent pipeline error (`ctx.authorErrorText`) has
    priority. No-op in visitor mode. A creator's store subscription
    re-renders it on every dispatch except one that moved only the
    creator's code state (`onlyCreatorCodesChanged`) and none of what the
    readout reads of it: the hand, its measurement, and which code the
    visit has seen. A held code's sightings dispatch about once per stable
    QR frame; a new pose of the same code, or a stored code's sighting, is
    shown at the next dispatch (as before the codes lived in the store).
  - `CreatorSetup.creatorDraftDecided(): boolean` - the creator draft's
    `readyForAr`, answered at once (always true on a visitor's page):
    false keeps AR unstarted and says why (read, deletion or question).
  - The leave guard's input carries `editWaits` (`draftGate.waiting()`):
    an edit waiting for the draft question makes leaving ask first. So does
    `textWaits`: a text typed in AR that is in its field only, refused in the
    sheet or not saved in the form of a new item.
  - `CreatorSetup.startAuthorPipeline(): boolean` - validates the printed
    size (opening step 2 when it is unusable), creates the author tracking
    controller into `ctx.qrController`; false keeps AR unstarted.
- Every `CreatorSetup` member is a property (handed to the hooks object
  unbound).
- `deps.codeTour` (optional; `ScanOpen`'s `onDetection`, `status`,
  `relation`) - step 4's scan-to-open (`scan-open.ts`, owned by
  `archive-open`). Every author detection is fed to it; the live readout
  appends `codeTourLine(status)` and "Tour: <label>" for the open tour; no
  status locks Save (a code of another tour joins the open tour, plan §13).
  A draft
  offered while a session runs also puts a note inside the overlay, where
  the offer itself cannot be seen. Without it, a no-op that
  is always quiet.

- `deps.summary` (optional; `summary-panel.ts`'s `show`/`hide`, authoring
  plan 2026-09-28-0953 §3.3, M3b) - the summary after Finish. Each
  successful Finish shows `buildSummaryModel` over the page-side visit log,
  the codes' stored poses (the level in hand, then the tour's other levels)
  and the objects the written manifest carries; a model that cannot be built
  hides the summary rather than failing the Finish. A new AR visit hides it
  (it is stale), and a closed tour hides it and empties the log.

## Invariants & assumptions

- **The alignment info counts device fixes only** (`authorAlignmentInfo`,
  through `device-gps-quality.ts`, over the positions since this session
  started): a code's votes share the GPS history, and counting them
  would stamp a code minted indoors with sixteen 5 m "fixes" per voted
  lock.
  The placement gate and the readout also read `codeVoted()` - a stored
  code voted in this visit (`ctx.viewerVotedLocks > 0`) - which opens
  placing without fixes; the mint still needs three device fixes.
  The quality is read once per GPS history: the store's arrays are
  immutable, so the same array and session start read the same, and the
  readout asks on every camera frame.
- **A visit's wait for a first fix** starts in `beginAuthorVisit`
  (`measuring.beginVisit()`, before the scene check): whether a stored
  code lines the visit up (`creator-measuring.ts`).
- **A stored code ignored as moved** (`ctx.viewerIgnoredText`): the line
  leads with `MOVED_CODE_SENTENCE` and "Placing goes by GPS.", as the
  visitor is told - its votes are withdrawn, so a visit it lined up waits
  for GPS again and the creator must learn why "Add" went grey.
- **Content that cannot be drawn** (`ctx.contentNotDrawn`, set and cleared by
  `ar-entry.ts`): the live line says `CONTENT_NOT_DRAWN` for the rest of the
  session, right after `ctx.placementNote`. That order keeps the once-said
  warning that nothing is backed up inside the two-line clamp. Test:
  `creator-setup.test.ts` "keeps the backup warning on the line, ahead of the
  message that the content cannot be drawn".

- **The troubleshooting recording's log** (authoring recording plan
  2026-09-28-0953, M1a; `tour-authoring-actions.ts`): a placed pin or photo
  dispatches `tourAuthoring/objectPlaced` (the record, the reticle in the
  world group's local frame for a pin via `worldToLocal`, the frame's capture
  pose for a photo, the store's alignment, the group's rendered matrix for a
  pin, the code last in view as its last fused evaluation stood - read with
  `last`, never `evaluate`, which would feed the motion detector - and the
  code's printed size, `ctx.activeSizeM`); a mint
  whose identity hash landed dispatches `tourAuthoring/codeMeasured` (inputs
  captured at the tap); a finish whose rebuild succeeded dispatches
  `tourAuthoring/finished` with the manifest written, before the session is
  ended; each settle dispatches `tourAuthoring/settled` (below). All are top-level dispatches (a handler, a promise continuation),
  never inside another dispatch. They change no state; without a recording
  the store writes nothing.

- **The settle, the refused correction's line, the page-side visit log
  and the summary after Finish:** `creator-settle.ts` (its sidecar holds
  the rules that were here). What the Finish and the readout do with it:
  - **A Finish removes from the list only what its zip carries** (the ids
    of the manifest it wrote): a photo that landed during the rebuild is in
    neither and waits, settled, for the next Finish.
  - **The scan card**: in a session of a tour with a measured
    code (`creatorScanCardShown`, `qr-author-mode.ts`), the visitor's
    `#scan-card` shows the creator's variant (`CREATOR_SCAN_CARD`) while
    `creator-codes.ts` holds no sighting of the code in hand (any code
    while none is in hand); it goes the moment this visit has one, and
    never locks a control. `renderAuthorReadout` renders it right after its
    creator check, before the readout's own early returns, so it follows
    every session change. Its x
    (`dom.scanCard.close`, `beforexrselect` cancelled like the panel's)
    closes it at once for the rest of the visit: `scanCardDismissed` is a
    closure flag, not store state, because it is transient UI nothing else
    reads; `endAuthorVisit` clears it, so each visit starts with the card.
    The readout itself no longer carries the sentence (the two-line clamp
    cut it). In a creator's session this file is the card's one writer;
    `ar-entry.ts` writes it only for a visitor. On a visitor page this
    file neither listens to the card's x nor renders it (the listeners
    and `renderScanCard` are gated on the creator mode).

- **Mint, automatic measuring, the print-size check:** `creator-measuring.ts`
  (its sidecar holds the rules that were here).
- **Finish:** `creator-finish.ts` (its sidecar holds the rules that were
  here); `finishReadiness` gates the button from the readout.
- **Hand-off and the Drive steps:** `creator-handoff.ts` (split out in
  the code book plan's M2; its sidecar holds what was here).
- **Save the debug data** (debug-captures plan M2): `creator-debug-save.ts`,
  wired before the Finish, which tells it of each file and the bytes it
  read (`debugSave`); `resetFinishStep` resets it with the hand-off. Its
  elements are `debugSave`, `debugSaveText`, `debugSaveButton` and
  `debugSaveStatus` of `CreatorSetupDom`.
- **Placement (M4, DEC-N9):** the gate, the pin and the photo are
  `creator-placement.ts` (its sidecar holds the rules that were here).
  The outcome of a placement is `ctx.placementNote`, shown until
  the next tap AHEAD of the live readout, never instead of it: it gates no
  control (it used to replace the readout and lock Save, which on a device
  without OPFS - the backup notice fires at tour open - left Save locked
  for good). After a failed Finish its error and the note share the line,
  the newer one first (`finish.noteAtEnd`), as the AR line shows only its
  start: a photo that landed during the rebuild must not hide the failure,
  and a note made after it can say that the retry saved nothing either.
  Placed objects survive a session end like
  the level; the finish step appends them to the manifest (at the wrapped
  path when the zip is wrapped) and writes the photos as
  `content/<id>.jpg`, then clears them - a re-opened tour or a re-measure
  must not append them again (M4 review #1). The entry assembly runs
  inside the finish's try, so a manifest the reader rejects fails the
  finish visibly instead of freezing the panel.
- The measured level survives a session end on purpose (finishing ends
  the session); a new measurement replaces it.
- **The AR status line is clamped to two lines** (2026-10-01,
  `data-clamped`, `statusExpanded`), the whole of it a tap away; the page
  is unclamped and each visit starts clamped. The live readout joins up to
  five sentences ABOVE the controls, and on a 360x640 phone with the
  code's re-measure offered and an object selected it pushed the last
  control below the first screen (`ar-layout.spec.js`). The smallest
  change: CSS clamps, the text is unchanged (screen readers and every
  check read the whole), and nothing has to decide which sentence the
  author can do without - the line already leads with what to act on.
  Test: `authoring-settle.test.ts` "the status line in AR is clamped".
  While the work is kept nowhere (no tour open, its tour.json loading or
  broken) only the CLAMPED line leads with the short form
  (`finishBlockedLead`, `qr-author-mode.ts`); an unclamped one - the
  page, or AR opened by a tap - ends with the full hint and takes no lead,
  so the fact is said once. Tests: `creator-setup.test.ts` "leads the
  clamped AR line with a short lead while the tour.json loads or is
  broken, and only there" and "still says on the page after AR ends that
  nothing placed is kept".
  Placing is locked in all three cases, and the live line says why
  whether or not work is held (the short lead speaks only with work):
  `NO_TOUR_PLACING_LOCKED`, `TOUR_LOADING_PLACING_LOCKED` and
  `TOUR_BROKEN_PLACING_LOCKED` (`qr-author-mode.ts`). Test:
  `creator-setup.test.ts` "says why placing stays locked after the tour's
  file did not read, with no work held".
- **Editing placed objects (authoring plan 2026-09-28-0953 §3.4, M4)**,
  through `object-editing.ts`:
  - **The hosted zip's objects are rendered in author mode**, keyed by id,
    through the same path as the earlier visits' objects: from geo in the
    earlier-visits frame, which moves under the world group once the code
    is seen (D10b). Before M4 they were invisible to an author reopening a
    tour. How the previews are kept in line, and where a photo's bytes
    come from: `creator-previews.ts`. A preview that failed (its picture
    or file did not load, its drawing threw) is said in the object list's
    note (`editing.report`, `notShownNote`: the newest failure named,
    the rest counted), said at each new failure only, and never in place
    of a held Undo (the report waits for the hold's end and is worded
    then, from `previews.notShownNow()`).
  - **Draft**: an edit is a record under the same id; a delete of a
    hosted object is `writeDraftDeletion`; the offer names changes and
    deletions (`restoreOfferText`); a restore replaces by id and brings
    deletions back as tombstones, the whole draft: every edit waits
    while it is undecided (`draft-edit-gate.ts`), and lands after the
    answer. The discard skips only this page's visit
    ids (`notLive`, `creator-draft.ts`).
  - **Overlay taps are not scene taps**: `beforexrselect` is cancelled on
    the panel (the PhysicsDemo pattern), so a tap on Delete does not also
    select what stands behind the button. The framework's reticle driver
    carries the `select` listener through its own `onSelect` option, and
    since M4 review #4 hands the tap's target ray as a second argument
    (backward compatible: MinimalExample's one-parameter handler is as it
    was), so the pick goes through the tapped point.
  - **No move question** since code book plan M6: the settle decides by
    itself whether a poster moved (`creator-settle.ts`, "The automatic
    code spots"); a sighting at a second print is kept out of the visit
    log, and a move or its undo is the code's move boundary.
  - The readout's "N items placed" counts only objects the zip does not
    carry; an edit of a hosted object is not a placement.
- Owns the session fields `lastDetectedText`, `activeSizeM`,
  `authorErrorText`, `mintGeneration`,
  `placedPreviews`, `placementNote`; changes the tour
  document (`tourDocument`) and makes the draft follow it (`follow`, once
  per page); reads `gpsSamplesAtSessionStart`, `reticle`, `latestFrame`
  (written by `ar-entry.ts`), `session`, `currentLevels`.

## Examples

```ts
const setup = wireCreatorSetup({
  ctx,
  mode,
  arStore,
  arController,
  seams,
  wizard,
  dom,
});
hooks.renderAuthorReadout = setup.renderAuthorReadout;
hooks.startAuthorPipeline = setup.startAuthorPipeline;
hooks.creatorDraftDecided = setup.creatorDraftDecided;
```

## Tests

The summary after Finish (M3b): `authoring-settle.test.ts` ("the summary
after Finish") walks two visits through the composed setup - each settle
writes its own visit file, the second visit's code through its PLAIN
alignment although its settle was code-corrected, both survive a new read,
and the Finish hands the summary both visits, the code and the pin; a
restored draft brings its visit back after a reload; a closed tour drops
the summary and the visits. `playwright-tests/summary.spec.js` drives the
real page.

`playwright-tests/ar-mode.spec.js` - "the creator measures the code,
finishes, and downloads a rebuilt zip that carries the level and
tour.json" drives the composed flow under the fakes (the real controller,
slice, alignment solve, mint, rebuild; the download captured by the fake)
and reads the produced zip back in node, including a placed pin and a
captured photo (their records and the photo's bytes), the refused pin
without a surface, the dismissed-picker branch and the identity-hole
re-entry. `fused-pose-wiring.test.ts` pins that the readout and the mint
use the fused pose, evaluated after every detection and re-read (a cache
hit) by the readout and the mint - so a tracking restart since the last
detection withdraws the pose instead of minting the old frame's (plan
§60-§61; milestone review of b4b #1). The
pure pieces are unit-tested in
`qr-author-mode.test.ts` (`authorStatusLine`, `setupHint`,
`finishReadiness`) and `tour-session.test.ts` (`archiveFileName`,
`readWholeArchive`, `loadTourManifest`). The recording's log:
`creator-setup.test.ts` (a pin's `objectPlaced`, its odometry position and
matrices, the code's size, and the reticle with the world group yawed 90
degrees) and `creator-finish.test.ts` (the finish's manifest). Anchoring (M2c):
`authoring-settle.test.ts` (rigid previews, the settle through the real
setup, its log and draft rewrite; each visit settling once - a page-side
Finish does not stop the next visit, a failed Finish leaves the visit to
settle at its end - and late photos joining their visit's settle, including
one landing during a live Finish; a restored object shown once the zero
arrives), `creator-finish.test.ts` (the settle at
Finish, once). Editing (M4): `authoring-settle.test.ts` (hosted objects
rendered and listed, edit, delete, move through the code correction, the
async states, tap-select, the overlay guard). The code's position at the settle (U3): `authoring-settle.test.ts` "the code's saved position, decided at the settle" (a replace after a reliable walk taking the pin next to the code along and leaving the one 60 m away, a hosted pin moved as an edit by id, R1's standing re-measure kept, a well-walked position kept, the result screen's line) plus the pure `code-position-rule`, `code-position-settle` and `move-with-code` tests. The
automatic code spots (M6): `authoring-settle.test.ts` "the automatic
code spots at the settle", the pure `code-spots`, `code-spot-settle` and
`level-spots` tests, and the e2e `code-auto-move.spec.js`.
`creator-finish.test.ts` (an edit replaces in place; a deletion filters
the object and takes a deleted photo's jpg out of the archive),
`creator-setup.test.ts` (a draft's edit and deletion offered and
restored, a draft the tour carries whole left alone, a live edit's file kept; "the
order of the draft's writes": an edit or deletion of a rejected id kept
across a crash after "Delete it", one made in the
same moment as "Delete it" surviving its sweep, a rejected file the sweep
could not remove not coming back after a claim, a rejection after the
change still holding, a change made while the draft opened written over
an older one, and a quick delete landing after a slow placement write),
the framework's `src/utils/keyed-chain.test.ts`, and
`playwright-tests/object-editing.spec.js`.
