# creator-document.ts

**Purpose:** the tour document as the phone's creator page holds it - a
handle over the shared `tourDocument` slice (`tour-document.ts`, D29-D31),
the one copy of the tour both pages edit. Beside the slice it keeps what
state must never hold, in side tables keyed by object id: a photo's
picture (a Blob) and where an object was placed in AR (its odometry pose
in one visit, `VisitPlacement`, `visit-settle.ts`). The session object carries one per page
(`ctx.tourDocument`, `tour-viewer-session.ts`); the phone keeps no other
copy of the tour.

## Public API

- `createCreatorDocument(store) -> CreatorDocument` - `store` is the page's
  (`createTourViewerStore`; any `CreatorDocumentStore`: `getState`,
  `dispatch`, `listenToDocument`). It opens the "no tour" document at once.
- Reads:
  - `state()` - the slice.
  - `manifest()` - the open tour's manifest as it stands (`manifestNow`:
    its frames moved, its setting and details applied); null while no tour
    is open (`open(null)`: a visitor's file without `tour.json`) and
    nothing was written. A creator's recording opens as an empty tour
    (`archive-open.ts`), so it reads a manifest from the start. The same object until the document changes.
  - `opened()` - the tour file as it was OPENED (the slice's `opened`):
    not what a Finish wrote since, nor this page's changes; null while no
    tour file is open. The phone's draft compares its records with it.
    The open gives a tour without an id a fresh one (`newTourId()`, Q-I)
    in what the writes start from - never in `opened()`, and never to
    "no tour".
  - `entries()` - this page's entries (`PlacedEntry`: the object, its
    `blob`, its `placement`), in order; the same array until the document
    or a side table changes.
  - `deleted()`, `objects()` (`documentObjects`, each entry joined:
    `CreatorObject`), `pictureOf(id)`.
- Changes - each first asks the slice's own guard and returns null when
  refused, else a `DocumentChange` whose `backedUp` settles once every
  draft write the change caused settled (true: all landed, or no draft
  follows):
  - `place(object, { blob?, placement?, ownStation? }, what)` -
    `canPlace`; the slice's station rule seats an object naming no station
    (the station holding it, or a new one anchored at it, under a fresh id
    the document does not use); with `ownStation` ("New station here")
    always a new one, even within another's radius. Returns the change,
    `ownStation` as asked, and the `object` as the document seated it
    (naming its station). It is a step `isLastStep` knows, so the page can
    offer to take it back. It never reads or changes the arm:
    the caller takes it when the item is committed (a photo at its
    shutter tap, not when its encode lands) and gives it back if the item
    is not placed (`creator-placement.ts`);
  - `edit(object, what)` - `objectFits`; the AR placement is kept;
  - `editStation(stationId, edit, what)` - a station's own fields
    (`StationEdit`: name, radius, texts, picture, a text of its story), one
    step, by the format's rules (`stationEditChange`). Null, nothing
    changed, for an unknown station, a refused edit and one that changes
    nothing: a caller that needs the words asks `stationWrite`
    (`editor/inspector-write-rules.ts`) first;
  - `move(object, what, placement?, joinStation?)` - null, nothing kept,
    for an id the document lacks or a spot its station cannot carry
    (`objectFits`). The object keeps its station, in or out of the circle,
    or changes to `joinStation` (the creator's answer, `move-question.ts`),
    and the station it left goes when that empties an automatic one. A
    move never starts a station. `placement` replaces the AR placement (a
    move in AR), else it is kept (a settle's re-pose);
  - `remove(id, what)` - null for an id the tour does not carry;
  - `moveStation(stationId, geo, what)` - D17, null for an unknown station;
  - `settleBatch()` - a settle's changes as ONE change:
    `moveStation(stationId, geo)` and `move(object)` (false for an
    unknown station or id; a move's AR placement kept) are staged by the slice's own reducer, so
    `state()` and `objects()` read the document as the changes so far
    leave it while nothing reaches the store, and `changes` lists them;
    `commit({ levels, hand, kept? }, what)` dispatches them with the
    settle's codes as one `settleApplied` and returns the change (null for
    no step, and for a second commit). `kept` is where an undo of it leads
    instead of the state before: the `changes` and codes of a second batch
    that is never committed itself.
    The settle commits through `creator-codes.ts`'s `applySettle`.
  - `addFiles(files)` - files brought into the tour (`BroughtFile`: the
    asset, its bytes, the name it was chosen under, a video's poster). They
    are handed to the draft first (`TourDocumentDraft.saveFiles`), then all are
    listed with the tour's assets, so no record names a file the draft was
    not asked to keep. No step: the item made of one is. False when one was
    not kept (it is in the tour all the same), null, nothing held, when the
    tour closed meanwhile. The bytes stand in the pictures' side table by the
    asset's id, where a save reads them;
  - `broughtFile(id)`, `bytesAt(path)` - the name and poster of a file
    brought in here, and its bytes by its path in the tour: the opened zip
    has neither;
  - `restore(work, what)` - a draft's work, already filtered by the
    page (a `TourRestore`: its objects, deletions and its settings
    record's part, as `settings-record-offer.ts`'s `restoreWithSettings`
    builds it), with its photos' pictures and the files it kept; one step;
  - `undo()` - `{ kind: "undone", what, backedUp }`, `{ kind: "nothing" }`,
    or refused: `"saving"` (`canStep`) or `"picture-gone"`
    (`picturesNeeded`, a photo whose picture this page does not hold).
    The step of a move in AR puts back the AR placement the move replaced,
    or none;
  - `isLastStep(change)` - whether `change`, a `place`, a `move` with a placement, a
    `remove`, an `edit`, an `editStation` or a settle's `commit`, is the step an `undo` takes back now: false
    while it waits, once dropped, for a move that changed nothing, and
    after any later change.
  - `settleLate(settle)` - run the settle of an item that landed after its
    visit: the step it takes, if any, is no change of the creator's;
  - `isLastChange(change)` - whether `change` (as for `isLastStep`) is the
    creator's last one: the last step, or followed by late settles alone.
    It decides what is said, never what is undone: an `undo()` then takes
    back the settle, so whoever offers one asks `isLastStep`;
  - `stands(change)` - whether such a change is a step of the open tour
    that no `undo` took back, whatever came after it. False once another
    tour opened, and for an edit that waited for the draft question. Asked
    before the end of its backup is said.
- `newStationArmed()`, `armNewStation(armed)` - the slice's
  `newStationArmed` flag (D8): no edit of the tour (no undo step, no
  revision, no draft write); gone when a tour opens or closes.
- `rename(name)` - the tour's name (the phone's one detail, plan W2):
  `detailsChange` with the other details as they stand - `renamed`
  (`backedUp`), `unchanged`, or `refused` with the reason (over 80
  characters, counted as a reader counts them; an empty name removes the
  title).
- `tourChanged()` - the tour's own fields (its name, a station's frame,
  its setting) changed since the last write (`tourFieldChanges`): work
  for a Finish though no object changed.
- `keepPicture(id, blob)` - a photo's picture as read from the opened file:
  a deleted photo's, for an undo after a write took it out, and a moved
  one's, for the draft. The draft's reader drops a photo's record that has
  no picture beside it, so a record of this page is saved again with the
  picture (`savedAgain`): true once that write landed, false when there was
  no record to save or it did not land.
- `open(manifest | null)`, `close()` - see the invariants.
- `saveLanded(written)` - a save of the open tour landed `written` (the
  save handle dispatched `saved`, `tour-document-save.ts`): the AR
  placements of the entries it took out go (what still waits for the
  draft question keeps its own: no file has it, and its late settle needs
  it), and the station anchors of
  the stations it carried. The save's begin and end are the handle's.
- The Finish's status in the save status (`finish-status.ts` reads it):
  `finishClaimed()` (the page's save slot as `"explicit"`; clears the last
  failure), `finishProgressed(progress)` (`save.progress`),
  `finishReleased(error?)` (lets the slot go; `error` is the failure, said
  until the next claim or the tour's close) and `finishWaits(waits)`
  (`save.finishWaits`, Done waiting for a measurement). The slot, its
  progress and the wait survive `open` and `close`.
- `follow(draft)` - the draft follows the document: `followDocument`
  (`tour-document-draft.ts`) from a listener after each edit, `followSave` after
  a landed save, and `followDocument` after
  each change of the codes the draft keeps (`isCodeChange`, plan M3b:
  never a tour's close, which empties the book and would wipe the closed
  tour's codes), with the hand read from the store's `creatorCodes` when
  it has one. Once per page (a second call throws: two drafts would write
  everything twice). A settings record written again after a refusal
  (`settingsUnsaved`) joins the next change's `backedUp`, so an undo can
  read "not backed up" for a write that was not its own.
- `stationPlacements()` - the AR anchors of the stations an object with
  an AR placement started, by station id (`StationPlacement`: the
  placement's `visit` and `local`, and the `item` it was started for), only stations the
  document has now; see the invariants. `StationPlacement` is the
  method's own shape, module-private.
- `revision()`; the types `CreatorObject`,
  `DocumentChange`, `CreatorDocumentStore` (`PlacedEntry`,
  `PlacedChange`, `DocumentUndo` and `DocumentRename` are the methods' own shapes,
  module-private).

## Invariants & assumptions

- **A held change** (`held: true`): while the page's draft question is
  undecided, an edit waits in the store's draft gate (`draft-edit-gate.ts`)
  and is not in the document yet. Its `backedUp` settles after it lands
  (true for a dropped one: nothing of it was left unsaved); its draft
  writes, made when the gate replays it, count as its own (`heldWrites`);
  a held placement is seated once it lands, against the document just
  before it (`heldLanding`). `landed` answers whether it landed (false:
  dropped). A dropped placement takes its photo's bytes and its AR
  placement out of the side tables, which it filled at the tap, so
  nothing in memory names an object that never came to be. A dropped
  move in AR puts back the placement it replaced (or none), since the
  document keeps the old pose and the settle re-poses an object from its
  placement: left in place, the new one would move the object to a spot
  the document never took. With several moves of one object waiting, what
  comes back is the last placement that landed, not the one an earlier
  waiting move had set.
- **An undone move takes its AR placement back** (`stepAt`): each move
  in AR notes, by the history position its step ends at, the placement it
  replaced. `undo` puts it back before its dispatch, so every reader of the
  undone document finds it. An entry older than the history
  (`TOUR_HISTORY_LIMIT`) goes, and all go with the tour. The history itself
  cannot hold it: a placement names one visit's odometry, which is
  meaningless in a saved tour.
- **The save status is the slice's**: `save` says whether a write runs
  for the undo (`canStep`); both pages save through the open's save
  handle (`tour-document-save.ts`), which begins and ends it, and the
  phone's Finish holds the page's save slot in the same status
  (`finishClaimed` / `finishReleased`, `creator-finish.ts.md`).

- **No tour is an open, empty document.** The slice takes edits only into
  an open document, and the creator may place before any tour is open
  (scan-to-open plan §9 #5). So "no tour" is an empty manifest the handle
  opened itself, told apart by identity: `manifest()` reads null there,
  as the session field it replaces did, until a write lands. A creator's
  file without `tour.json` is NOT "no tour": the page opens it as an
  empty manifest of its own (a real, unnamed tour), whose stations the
  HUD, the settle and the write read from the first placement.
- **`open` carries nothing.** Placing is locked while no tour is open,
  and while an opening tour's manifest is still loading
  (`creator-placement.ts`: only an open tour keeps a draft on this phone),
  so the empty document holds no work when a tour opens; anything of
  another tour was dropped at its `close`, side tables included (M4 review
  #1: carried into another tour it would be written into ITS zip). The
  document itself still takes a placement with no tour open (it does not
  know the gate), which its tests use.
- **A station's AR anchor is a side table too** (`stationPlacements()`,
  `StationPlacement`): a station a placement or a move
  started for an object with an AR placement is anchored at that
  placement, with the object's id (`item`), whose moment the anchor
  settles at - the station rule anchors the frame where its first item
  stands, so the anchor's odometry pose is that item's. The visit's settle
  re-poses such a station with the visit's objects (`creator-settle.ts`).
  Only stations the document has now are listed (an undo hides one, a redo
  brings it back with its anchor); a close drops them all, and a write
  drops those of the stations it carried (they are the file's now, as its
  items' placements go). A station started without an AR placement (a
  draft's, a hosted one) has none.
- **Side tables are set before the dispatch**, so the listener's
  `pictureOf` finds a new photo's picture. Pictures stay until the tour
  closes (an undo after a write needs them); a placement goes when a write
  takes its entry out (as the entry did before the document held it).
- **The draft's writes are collected synchronously.** RTK's listener
  middleware calls the effect inside the dispatch, so the writes a change
  causes are known when `change` returns - the test "writes each change
  from the listener" pins it.
- **`manifest()` is memoized on every field `manifestNow` reads**: the
  written file, the frames, the entries, the tombstones (`deleted`: a
  cover whose photo is deleted is none, `effectiveDetails`), the setting
  and the details. The tombstones are in the key although each reducer
  that changes them also replaces `placed` today; a later reducer that
  touched only them would otherwise serve a stale manifest.
- Nothing here re-implements a document rule: every guard is the slice's
  exported one, asked first so a page can say why in its own words.

## Examples

```ts
const ctx = createTourViewerSession(arStore); // ctx.tourDocument
ctx.tourDocument.follow({ ...draftObjectWrites(draft), saveSettings });
const placed = ctx.tourDocument.place(pin, { placement }, `the pin "Gate"`);
if (placed === null) note("That spot is too far from its station.");
else void placed.backedUp.then((ok) => ok || draft.warnNoBackup());
```

## Tests

- `creator-document.test.ts` - no tour and a tour opening (a file without `tour.json`, a close dropping everything), the identities
  readers memoize on (a new manifest when only the tombstones change,
  driven through a store that serves that state, since no reducer makes
  it), the guards (a known id, a move beyond reach, an
  unknown station), the placement kept or replaced, undo (refused while a
  write runs, refused without a picture), a write taking an entry and its
  placement out, the stations' AR anchors (a placement's, a move's in AR
  and by a settle; none without an AR placement or for a
  tour's station; kept through undo and redo; gone with the tour and for a
  written station), a station's edit (one step, refused, dropped by the
  document, held, its draft write), and the draft following (writes from the listener with
  the picture, a failure reported to its change, the station poses'
  record, nothing for an open, a close or a landed write); a settle's
  batch (its staged reads, the store untouched until the commit, one step,
  one commit only, no step for nothing, the anchor of a station a move in
  it started - the last two checked to fail with the commit's guard and
  its anchoring turned off); the codes record followed, with the hand,
  and not written at a tour's close; a held placement or move in AR
  dropped or landed (a dropped move puts back the placement it replaced,
  or none, and two of them the last one that landed); the undo of a move in
  AR (the placement it replaced or none, moves that waited, and a property
  over any order of moves, texts and undos); late settles after a
  change (not the creator's, until they change or undo something or open
  another tour); whether an edit stands (until
  its own step is undone, not in the next tour).
- The composed phone: `authoring-settle.test.ts`, `creator-setup.test.ts`,
  `creator-finish.test.ts`, `tour-document-parity.test.ts`.
