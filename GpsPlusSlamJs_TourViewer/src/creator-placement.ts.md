# creator-placement.ts

## Purpose

Placing an item of any kind, or a photo, in AR: the gate a placement needs,
the one way an item comes to stand at the ring, the form for a short text's
words, the photo's capture, and the troubleshooting recording's record of
each placement.

## Public API

- `wireCreatorPlacement({ ctx, arStore, arController, seams, dom, alignmentPicks, draft, previews, alignmentInfo, codeVoted?, sizeOf, settledVisit, lateArrival, settleLate, stationOf?, stationNameOf?, settleInputs?, placedNow?, offerUndo?, sayWritten?, render }): CreatorPlacement`
  - `codeVoted()` (optional, default false): a code the tour stores voted
    in this visit (`creator-setup.ts`: `ctx.viewerVotedLocks > 0`).
  - `placedNow(id)` (optional) - an item (no photo) was placed in the visit
    that runs: the page selects it, so the fingers can move it at once. Not
    called while something else is in the creator's hands (a file can take
    seconds to land): the words of a next short text, whose form a selection
    closes; an item's open sheet, which would change to the new one under the
    typing; an item that a finger holds.
  - `offerUndo(offer)`, `sayWritten(writes, outcome)` (optional) - the
    strip's Undo of such a placement, and how it ended.
  - `dom` (`CreatorPlacementDom`): `addButton` (enabled, hidden and shown
    here; its press is `creator-ar-add.ts`'s), `pinLabel`, `pinSave`,
    `pinCancel`, `photoButton`, `newStationButton?` ("New station
    here", below), whose clicks this module handles; `pinLabelCount?`,
    the pin text's "12 / 40" beside the field (`pin-text.ts`), counted as
    it is typed, marked `data-over` past the limit, shown and hidden with
    the field and recounted when the page clears it; `pinDescription?` and
    `pinDescriptionCount?`, the pin's optional description (at most 160
    characters, `PIN_DESCRIPTION_MAX_CHARS`) and its "12 / 160", shown,
    hidden, cleared and recounted with the pin's text. Save refuses a
    description past its cap with the texts kept, and places the pin with
    the description trimmed and in NFC (none when blank).
  - `seams`: `getArWorldGroup` (the odometry frame a placement is kept
    in), `encodeFrameJpeg` (the photo's bytes).
  - `settledVisit(visit)` - the settle record of a visit that already
    settled; `lateArrival(visit, photo)` logs a photo minted through it as
    that settle's late arrival; `settleLate(visit, id, placed)` settles an item
    that waited for the draft question and landed after its visit's settle;
    told of every item placed, it does nothing while the visit runs
    (`creator-settle.ts` owns the settle).
  - `stationOf(id)` (optional, tour editor plan 2026-10-17-1816 W3 "AR
    authoring") - where the just-placed object went among the stations,
    as `creator-stations.ts` words it ("it starts Station 2", "in
    Station 1"), or null. The pin's and the photo's note carry it after
    "placed" (`Pin "Gate" placed - in Station 1 · ...`); absent or null,
    the note names no station.
  - `stationNameOf(id)` (optional) - the name of the station the
    object is in ("Station 2", `creator-stations.ts` `nameOf`), for a
    "New station here" placement's note.
  - `pinFormOpened()` (optional) - told when the pin's form opens: the
    page gives up a sheet still on its way, which would hide the form.
- `CreatorPlacement`:
  - `allowed()` - the gate below, re-checked at every tap; the object
    list asks it too.
  - `startText(view)` - opens the form for a short text that will stand in
    `view` (a pin, a sign, an edge hint, a ground arrow), worded for it.
  - `placeNew(item, liftM?)` - places `item` at the ring as it is now; null,
    or why the tour did not take it, which is in the note too: no surface, no
    GPS, a running Finish, a tour that is not open, a visit that is over.
    A short text's form says the same reasons.
  - `renderButtons()` - the Add and photo buttons enabled by the gate (the
    photo also needs a frame); the label input hidden when closed. In
    object mode (`deps.objectSelected()`, polish round M3, B5) both are
    hidden and an open label input closes: the selected object's own
    actions take their place. A station whose sheet is still on its way
    counts as not selected: its code can take long, and nothing on screen
    would close it.
  - `countLine()` - " · N items placed" for the readout: only objects
    the zip does not carry (an edit of a hosted object is not a placement),
    or "" with none.
  - `holdsText()` - a typed text stands in the form, or is on its way back
    into it, and nowhere else: leaving the tour asks first.
  - `reset()` - a tour closed: the texts typed in it go, the field's and
    those on their way back.

## Invariants & assumptions

- **One way for every item** (`placeAtRing`), a short text's Save included:
  the ring's spot, the mint, the station rule, the wait for the draft
  question, the settle, the recording's record, the note, one Undo.
  - **It faces the creator** where its view shows a turn (`turnsWithPose`):
    turned about up only, with the room (`facing: "room"`), so the settle
    turns it with the visit. A ground arrow runs ahead of the creator
    instead: they show the way. A pin and a view that turns by itself face
    north by the compass, and so does everything while the phone's own
    place is not known.
  - **It stands on the ground**: `liftM` raises one whose pose is its middle
    (a picture, a video). The recording's record keeps the ring's own place.
  - **One Undo**, while nothing came after it: the item goes, and with it a
    station it started. It is that visit's: the visit's end lets it go.
  - **It is said, offered and selected though the scene cannot be drawn**, and
    a photo and the Undo likewise: an error of the recording's log or of the
    drawing is logged and not thrown on (`object-editing.ts` `follow`), for the
    tour has the item.
- A placement that waits for the draft question (`held`,
  `draft-edit-gate.ts`) gets no refusal note from `placeInTour`, which
  returns null for it, as for one that landed (else the reason it did not):
  the note says where the question is answered, for each item that waits (the
  gate itself asks at the first only), and the
  placement lands after the answer. Landed, it is a placement like any
  other: logged and said, by
  the one callback `placeInTour` runs once an object is in. The log's raw
  inputs are read at the tap (`placementLog`), because at the landing the
  phone is elsewhere and the visit may be over (`authoring-settle.test.ts`,
  "a placement that waited, once it lands"). In AR the question is
  answered after the visit, so its settle ran without the item: it is
  settled as it lands (`settleLate`, which leaves a photo minted through
  its settled visit alone), or it would keep the position of the
  tap for good. An error in what follows a placement (the log, the scene) is
  logged, and the item settled all the same. It keeps the "New station
  here" arm it took while it waits
  and when it lands (it lands with that station). Dropped instead
  (Restore, "Not now": `DocumentChange.landed` answers false), it was
  never placed, so the arm comes back as for any placement that did not
  happen - into the visit it was taken in only (`giveBackNewStationArm`),
  and the readout renders (`creator-setup.test.ts`, "'New station here'").
- **A short text leaves its form at Save**, waiting or placed, so that a
  second tap cannot make it twice. Refused, it stands in the open form again.
  One that waited and is not made (Restore, "Not now") comes back into the
  field; while other words stand there it waits for the next empty form.
  One whose tour closed is gone: its words are not the next tour's.
- A pin's pick opens when the document takes it: at Save, or, for one that
  waited for the draft question, when it lands in the visit it was placed
  in. A station the item started takes the item's moment as its own
  (`noteStation`), so moving the item later leaves the station's anchor.
- A new pin's text is taken in NFC (`inputText`) before it is trimmed
  and counted (B2a review 6).
- **The gate:** allowed only with a tour open on the page
  (`ctx.session`), under THIS session's GPS alignment (a
  matrix and at least `MIN_ALIGNMENT_SAMPLES` fixes since the session
  started, M4 review #2), a running session and no rebuild in flight;
  re-checked at every tap.
  - **The open tour:** only an open tour keeps a draft on this phone, so
    work placed with none lived in memory alone and a reload or an AR
    crash lost it silently. Pin, Photo and New station stay locked until
    the tour opens - from its printed code through the camera
    (`scan-open.ts`), or from a link or a file - and the panel's first
    line says so (`NO_TOUR_PLACING_LOCKED` in `qr-author-mode.ts`).
  - **Open means its manifest settled** (the store's `viewerSession`,
    `selectManifestStatus`), not
    only the session set: the page sets the session before `tour.json`
    has arrived, and only the manifest's settle opens the tour document
    (`archive-open.ts`). A pin placed in between landed in the "no tour"
    document and the settle's `open` dropped it. While it loads the line
    says so (`TOUR_LOADING_PLACING_LOCKED`); a manifest that reads
    `broken` keeps placing locked (no draft, and the finish refuses; a
    running Finish locks it too, `finishRunning`, `finish-status.ts`), and
    the line says so too (`TOUR_BROKEN_PLACING_LOCKED`).
    Tests: `creator-setup.test.ts`, "placing is locked while no tour is
    open".
  - **Or a stored code's votes:** in a visit with no device fix a code the
    tour stores lines the session up by its votes (`creator-measuring.ts`),
    and the gate accepts "a stored code voted in this visit" in place of
    the three fixes - the matrix is still required. The fix count stays
    device fixes only (`device-gps-quality.ts`), so the votes never pass
    for GPS. This is an alternative, never a requirement: a visit without
    codes places by GPS exactly as below.
- **Never a measured code** (field test 2, F5; owner, 2026-10-09):
  placing an object is GPS and tracking (or a stored code's votes, above)
  only, so a tour builder with no codes places exactly as this one does;
  the module never reads a code, only whether a stored code voted in this
  visit. The
  gate used to need a measured code too: adopting a new print size
  mid-walk emptied the hand and greyed the buttons for the rest of the
  loop. An object placed with no code in the visit is settled through the
  visit's own alignment (`visit-settle.ts`, basis `visit-alignment`). A short
  text's row reads the hit-test reticle (a surface must be under it, else the
  panel says so), opens the overlay label input (with a Cancel), and Save
  (refused with the field kept while the text is past a pin's 40
  characters, `pin-text.ts`: the tour file would refuse it at the Finish)
  mints a pin (a short text in its `pin` view) from the reticle's GPS-world position
  (`content-placement.ts`; the reticle rides the alignment on the world
  group, which lands in the frame it arrives, so the pin and the photo's
  target-matrix mint read the same alignment, with no frame between them);
  "Capture a photo here" encodes the latest camera frame's pixels
  (`ctx.latestFrame.image`) through `seams.encodeFrameJpeg` and mints a
  picture (its `plane` view, its own image asset) from THAT frame's raw capture pose
  (`ctx.latestFrame.cameraPose`) through the session alignment, keeping the
  JPEG for the rebuild. One photo is in flight at a time: its button
  stays disabled from the tap until the encode lands or fails, through
  every render meanwhile (`capturing`; the "Capturing…" note used to
  re-render it enabled at once). The photo and its placement therefore describe the
  same moment; the pose used to be read at tap time (QR perf plan 2026-09-23
  M4). A frame older than `PHOTO_FRAME_MAX_AGE_MS` (1 s) is refused -
  `photo-frame.ts`, because frames stop during a tracking loss while
  `latestFrame` keeps the last one. Each placement renders its own preview (`renderTourObjects`;
  `ctx.placedPreviews`, one handle per object, so two placements cannot
  race each other's disposal and a photo is decoded once). A preview of an
  object placed in the RUNNING visit is rigid (decision D2, plan §3.2, M2c):
  it goes under the AR world group at its odometry pose, kept beside the
  document as the entry's `placement` (`VisitPlacement`,
  `visit-settle.ts`; a pin's reticle through the world group's matrix, its
  facing a compass heading, north (`facing: "geo"`), drawn through the
  alignment the settle would use now (`writeArPose`, `ar-pose-write.ts`,
  with `settleInputs`); a photo's capture pose through `odomNueFromWebXr`,
  its facing the room's), so a
  GPS re-solve moves it together with the camera instead of sliding it
  against the world (symptom A). Anything else - a restored draft object,
  an earlier visit's - has only its geo and is placed from it.
- **A photo whose visit settled while it encoded** (its session ended, or
  a Finish ran) is minted through that visit's recorded alignment and zero,
  not the store's, which may already belong to no visit; it is then
  settled, and logged as the settle's late arrival. One whose visit is over
  without a record (its settle threw) is minted through the alignment of
  its tap: the store's may be another visit's by then, and would put it
  tens of metres off. `settleLate` then says that it is not corrected. Its
  pick opens at the capture, not when the encode lands: by then the
  alignment may be a later moment's.
- **The troubleshooting recording's record** (`tourAuthoring/objectPlaced`):
  dispatched once the document took the object, with the object as the
  document took it (naming its own station after "New station here") and the
  raw inputs as the tap (a photo: its encode's end) saw them - the reticle
  in the world group's frame for a pin, the frame's capture pose for a
  photo, the store's alignment, the group's matrix, the code last in view
  (read with `last`, never re-evaluated) and its printed size.
- Every outcome is `ctx.placementNote` (see `creator-setup.ts.md`).
- **"New station here"**:
  places closer than about 40 m cannot be separated by any automatic
  radius, so the chip makes the NEXT placed item start its own station,
  anchored where it is placed, even within R of another. Decisions
  inferred from the existing chips and rules (r886):
  - **A toggle, and its state is the document's**: a tap arms it, a second
    tap disarms it; the flag is the `tourDocument` slice's
    `newStationArmed` (`ctx.tourDocument.armNewStation`), never module
    scope. `aria-pressed` shows it (the page draws an accent ring), and
    the station line says "What you place next starts a new station here."
    while it is armed (`creator-stations.ts`). Arming says "The next
    item starts a new station here." in the note; disarming clears it.
  - **Taken when the item is committed, and handed to the document**
    (`ownStation` of `CreatorDocument.place`): a pin at Save, a photo
    at its SHUTTER TAP - not when its encode lands, which is async (r886
    review M4): read then, the arm missed a photo whose visit ended
    meanwhile (the visit's end disarms) and went to a photo shot before
    the creator armed. One arm therefore starts one station: the chip
    shows it taken during the encode, and an arm set meanwhile is for the
    NEXT item. An item that is not placed gives it back, so the creator
    can try again: a failed encode, no usable alignment, or a refusal by
    the document's guard - but only into the visit it was taken in (a
    visit that ended disarmed it for good). Checks that fail before the
    commit never take it: no text typed, a text too long, the label input cancelled, no
    surface under the ring, no GPS fix, no camera frame. A refusal by the
    document's guard is named by its reason (`placeRefusal`): an id the
    tour deleted, one it carries already, or a spot too far from its
    station.
  - **The late arrival is logged with the photo as the document took
    it** (naming its own station). The settle's log records each object's
    id and geo only, so the station itself is not in that record.
  - **The result is said in the placement note**, the phone creator's one
    channel for every placement outcome (the invariant above), not a
    separate toast: `Pin "Gate" placed - New station started: Station 2 ·
2 items placed.` (the station named as `placedIn` would, hedged
    while the walk's photos are pending).
  - **It looks and steps aside like the other chips**: the photo chip's
    dark pill, the same gate (disabled when a placement is not allowed),
    hidden in object mode and while a pin's text is typed, its label
    folding to its icon after its first use (`folding-label.ts`). It
    sits on its own line above the pin and the photo, on every screen,
    and comes first in the markup (the page's CSS and `index.html`): the
    focus and reading order is the order on screen (WCAG 2.4.3). A
    reversed wrap, as first built, kept a wide screen to one row but put
    the chip's tab stop after the photo while it showed above the pin
    (r886 review L4); the cost of the fix is one row more on a wide
    screen.
  - **Disarmed at the end of an AR visit** (`creator-setup.ts`) and when
    a tour opens or closes (the slice's initial state); an undo of the
    placement takes its station away and does not re-arm.
  - Not built here: the desktop half (the tree's "+", the inspector's
    "Move to a new station") comes with the 3D editor;
    `tour-document-parity.test.ts` carries it as a by-design row.

## Tests

`creator-placement.test.ts`: an item of any kind at the ring (where it
stands, its facing from any side and in any frame, its selection, its Undo,
its words though the scene cannot be drawn, the refusals) and the form in each view of a short text.
Composed, through `wireCreatorSetup`: `authoring-settle.test.ts` (pins and
photos placed rigid, the late-arriving photo and its one step in the
history, the gate),
`creator-setup.test.ts` (a text that waits for the draft question: saved
once, said, given back, gone with its tour; "New station here": the armed state and a second
tap, a pin within R starting its own station with the note, the one-shot,
the arm kept when nothing was placed, the undo, the visit's end),
`authoring-settle.test.ts` ("New station here" and a photo: the arm taken
at the shutter tap, a visit ended during the encode, an arm set during
"Capturing...", the arm given back after a failed encode but not into an
ended visit),
`playwright-tests/creator-stations.spec.js` (the same through the page and
the written tour),
`authoring-recording.test.ts` (the placement's record) and the e2e
placement specs. The sampled mutants that touch placement
(`scripts/fixtures/creator-setup.mutants.json`) are killed.
