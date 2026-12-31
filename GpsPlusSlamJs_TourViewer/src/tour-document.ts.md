# tour-document.ts

**Purpose:** the ONE Redux slice for the tour a creator edits (decisions
D29-D31 of the tour editor plan, and the root rule "App state lives in the
Redux store"): the tour as opened and as last written, the edits not yet
written, the station frames, the tour-level setting and details, an undo
history over the whole document, and the save status. Shared by every
page that edits a tour: the desktop editor (`editor/editor-session.ts`)
today, the phone's creator in a later milestone. Mounted in the Tour
Viewer's store (`createTourViewerStore`, `tour-viewer-session.ts`) as
`tourDocument`; its actions are not written into the phone's recordings.

It lives at the top of `src/` so both pages may import it; the shared pure
rules it composes (`object-edits.ts`, `finish-rebuild.ts`,
`tour-content.ts`, `authoring-draft.ts`, `tour-details-form.ts`) are its
reducers' building blocks, so a page cannot apply them differently.

## State (`TourDocumentState`)

- `generation` - counts the opens; a late answer (a save of a tour closed
  meanwhile) names the generation it began on and is ignored for another.
- `opened`, `written` - the tour as opened, and as last written (the
  opened one until a save landed); null before an open.
- `stations: StationFrame[]` - every station without its free blocks (`geo`,
  radii, title, its stories with everything in them, its plain folders
  with their poses, titles and nested folders but none of their blocks,
  `frameChildren`): the frames as they stand, moved by `stationMoved`,
  started by the station rule (below) and dropped with the last object of
  an automatic one, in the order they were made.
- `placed: EditEntry[]` - objects placed, edited or moved, in the world,
  one entry per id; pending while the written file, read through the
  document's frames, does not hold them by content (`unsavedEntries`): a
  station's rigid move leaves its items unchanged inside it, so only the
  frame is pending.
- `deleted: string[]` - ids of written objects deleted and not yet written.
- `writtenBefore: TourManifest[]` - what the saves before the last one wrote,
  oldest first, for the draft's measure (`filesToOpen`); without the opened
  tour. Emptied when a write in place arrives (`saveDelivered`), so saves in
  place do not pile up.
- `needsNoGps`, `details` (`TourDetailFields`) - the setting and the details
  as set; `detailsRecorded` and `stationsRecorded` say the draft's
  settings record carries the details, and the station poses (`StationPose`,
  `{ id, geo }`: set by a station move or by an open whose frames moved,
  review #1 of the tour document milestone - without them a reload after a
  station move restored its items under the file's frame, so they landed
  elsewhere).
- `framesRecorded` - the draft's settings record carries the stations
  edited beyond their pose or added here, whole (`frames`,
  `recordedFrames`), their order when a restore needs it (`order`,
  `recordedOrder`) and the written stations gone since the open
  (`deletedStations`): set by a station's edit, add, delete, reorder or
  copy, by a step whose frames differ beyond a pose, and by a restore that
  brought any of them back.
- `deletedStations: string[]` - written stations a station's delete
  removed. A written station no frame names otherwise follows the frames
  when it is bare (`withFrames`, below), so without this list a deleted
  bare station would come back as one its items left. Kept in each view
  (absent when empty), so an undo of the delete brings the station back;
  a landed save drops the ids the write left out.
- `handMade: string[]` - the stations the creator added by hand since the
  open (`stationAdded`). Each keeps itself as a title would: an untitled
  one with nothing in it is not dropped as emptied (`withoutEmptied`), is
  kept in the frames (`keptBare`) and written, and comes back from a
  draft (the settings record's `handMadeStations`). Only grows while the
  tour is open; no step of the history.
- `past` / `future: TourHistoryStep[]` - the history: each step a
  `TourDocumentView` (`stations`, the world `objects`, `needsNoGps`,
  `details`, `deletedStations` when any) and the edit in words. At most
  `TOUR_HISTORY_LIMIT` (200).
- `revision` - counts every edit, undo and redo.
- `position` - where the document stands in its history: 0 at the open,
  one more for an edit or a redo, one less for an undo. Absolute (the
  history's bound drops old steps, never renumbers them), so a save names
  the view it wrote (`save.inPlaceAt`).
- `save: TourSaveStatus` - what used to be the desktop page's module-scope
  save flags: `status` (`idle` / `saving` / `error`, derived: saving while
  the page's slot is held or a rebuild runs), `error` (the last failure's
  words), `by` (who holds the page's one save slot: `explicit`, `auto`,
  `walk`), `rebuilds` (the session's queued rebuilds: an undo waits),
  `queued` (a Save waiting for the autosave), `built`, `delivered`
  (in place or downloaded, under which name), `largeTour`, `cannotSave`,
  `inPlaceAt` and `resave` (D33, below), and `inPlaceAssets` /
  `writingAssets` (the files the last arrived write in place holds, and
  those of the in-place build still being written).

- `newStationArmed` - the phone's "New station here" is armed: the
  next placement starts its own station. An
  authoring flag of the page, kept here because this is the slice that
  holds the page's authoring state (the save slot too); `tourAuthoring/*`
  has no reducer by design. Not an edit: no history, no revision, no draft
  write. The initial state, so `opened` and `closed` disarm it. The
  phone's handle mints the station id and consumes the flag
  (`creator-document.ts`).

- `codes` - the tour's codes (debug-captures plan M3a): `book`, every
  code this page took in the order it took them (`code-book.ts`'s
  `TourCode`: saved text, hosted text from the first Finish on, the
  measurement per code, what the last Finish wrote), and `hosted`, the
  open tour's level files `{ session, texts, unreadable }` held per open
  (`session` is the page's open counter). No history step, no draft write,
  and NOT reset by `opened` or `closed`: the phone reads `tour.json` and
  the levels concurrently, so either may land first. The code in hand and
  the visit's sightings are the page's, in `creatorCodes`
  (`creator-codes-slice.ts`).

Blobs are never state: every file's bytes - a photo's picture, a file
brought in - live in the session's one files table keyed by asset id
(`editor-session.ts` `files`), handed to the draft and to the rebuild by
the session.

## Actions (`tourDocumentActions`)

- `opened({ manifest, newTourId? })` - everything before it is gone;
  `generation` + 1. A tour without an id of its own takes `newTourId` into
  `written` (debug-captures plan, Q-I): minted by the page that opens it
  (`newTourId()` of `tour-file-key.ts`; a reducer draws no random
  numbers), so every write carries it; `opened` stays the file's tour as
  read, and the id reads as no change. A tour's own id is never replaced.
  An earlier file's debug camera captures (`captureSpots`) never reach
  it: the format no longer has the field and the reader ignores it, so
  the document opens the file's stations as written.
  Only who holds the page's save slot (`save.by`) is kept: the slot is
  the page's, and the save holding it lets it go once it sees its tour
  gone (as the page's own flag behaved).
- `placed` / `edited` / `moved({ object, what, newStationId?, newStation?,
afterHome?, joinStation? })`
  - one entry per id (`upsertPlaced`): a new object, a pin's text, a move
    on the map or in AR. Three names so a log reads as what happened. None
    changes anything for a pending object put again with the same content
    and the same stations (`objectContentKey`): the AR settle re-poses
    every object of a visit, and an unchanged one is no step - it would
    withdraw a delete's Undo. `moved` with `newStation` and `afterHome`
    puts the station it starts right after the one the object left (in
    its place when that one is dropped as emptied) instead of at the
    end, and sets `framesRecorded` so the draft records that order.
    An object that changes station (`joinStation`, or `newStation`)
    leaves its plain folders (`seatedIn`), as `childMoved` does: a
    folder belongs to its station, and moved back the object comes back
    free, not into its old folder.
- **Every object belongs to a station from the moment it is placed** (the
  station rule, `seatByRule`). It reads the stations of `manifestNow` (a
  written station no frame names still counts: seated in, it is listed
  back where it stood in the file, before the first frame the file lists
  after it - where a reload from the draft, which records no order for a
  move, puts it; appended after the others, the live order differed from
  the reload's) and seats an object naming
  no station in the NEAREST station whose OWN `foundRadiusM` holds it
  (`station-assign.ts` `stationHolding`: horizontal, the radius itself
  inside, a tie to the earlier station) and whose frame can carry it
  (`TOUR_ITEM_MAX_OFFSET_M` per axis: a found radius has no upper bound,
  so a 50 km radius never takes an object 20 km away), or starts a new automatic station
  anchored at it (`tour-content.ts` `automaticStationFrame`: found 25 m,
  activates 50 m, turned like north, arrow hint, no story), appended to
  `stations`. The new station's id is minted OUTSIDE the reducer: the
  caller passes `newStationId`, or the action's `prepare` mints one
  (`newObjectId`), so the reducer stays pure and a test can pin it; a
  taken id changes nothing.
  - `placed`: refused for an id the document carries or deleted (its
    tombstone would hide the placement), or naming a station it lacks or
    too far from it (`canPlace`). An object naming a station keeps it;
    one naming none is seated by the rule; "New station here"
    (`newStation: true`) always starts a new station, even within
    another's radius.
  - `edited`: keeps the object's station (`objectFits`); an object naming
    none, of an id the document lacks, changes nothing.
  - `moved` (`objectKept`): a move never starts a station. The object
    keeps its station (whose anchor stays put), in or out of the circle,
    or changes to `joinStation`, the creator's answer to the question of
    `move-question.ts`. A spot past that station's reach
    (`objectFits`, the format's bound) or a `joinStation` the document
    lacks changes nothing: the caller refuses and says so. A change of
    station (`joinStation` and `newStation` alike) keeps an item's
    viewpoint and aim point at their spot in the world
    (`station-points.ts`): their numbers are in the station's frame. Only
    `newStation: true`, "Move to a new station", starts one. A radius
    lowered under its objects moves none of them: they stay in the
    station, outside the circle, until moved. An object outside its circle
    is listed by Problems (`tour-problems.ts`). The station it left goes in the same step when that leaves
    it an EMPTY AUTOMATIC station: no object names it, and nothing of its
    own (`keepsItself` of `tour-content.ts`: a title, a story, a
    non-blank description, a card image naming an image asset) keeps it.
    An unknown id changes nothing.
  - One step each: an undo gives the stations back exactly as they were.
- `deleted({ id, what })` - `deleteObject`: the entry goes, a written
  object gets a tombstone, and its station goes too when that leaves it an
  empty automatic station (as for a move); an unknown id changes nothing.
  "Written" is the file's view: an object moved out of a station that was
  then deleted is still in the file (in that station's items), so its
  delete gets a tombstone too - the draft and the rebuild know a delete by
  its tombstone alone (without it a reload brought the object back with
  its station, and a save kept a photo's picture in the zip).
- `stationMoved({ stationId, geo, what, byHand? })` - the frame moves, and every
  object of the station becomes an edit at the spot the moved frame gives
  it (its local pose kept), as the phone's settle leaves its lists; an
  unknown station changes nothing. `byHand`: raised where it stands, its items
  come out of the ground they were pushed into (`posedInGround`). Without it (a
  settle, which corrects the ground's height with theirs) they keep their depth.
- `settleApplied({ changes, codes, hand, what, kept? })` - a settle as ONE
  step: `changes` (`SettleChange[]`, in the settle's order:
  `{ kind: "station", stationId, geo }` by `stationMoved`'s rule, `{ kind:
"object", object }` as a `moved` without an answer: it keeps its station) applied one after the
  other, each reading the document as the ones before left it; then
  `codes` saved (`withSaved`) and the hand named after them winning
  (`withHand`). The step keeps each code whose saved text it changed with
  its earlier text (`TourHistoryStep.codes`), so its undo puts the text
  back and its redo the new one - only while the code still holds the
  text the step left (the codes take no step of their own: a code
  measured again since is newer work, and the step leaves it). No step
  when nothing moved and no saved text changed. With `kept`
  (`{ changes, codes }`, what the settle makes when the codes it would
  change by itself stay where they stand) the history gets TWO steps, first
  to that state, then to the settle's: an undo leads to the kept state, a
  second one to the state before. The document is still made from the state
  before by `changes` alone, so it ends the same as without `kept`, in one
  action.
- `handReleased({ levelIds })` - no change of the document: the hand of
  `creatorCodes` lets go of a code an undo or a redo took the saved text
  of (`creator-codes.ts`'s listener dispatches it).
- `settingsChanged({ needsNoGps, what })`, `detailsChanged({ details, needsNoGps?, what })`
  - the details as checked by `checkDetailsForm`; `detailsChanged` takes
    the setting too when Tour details applies both, so they are one step.
- `undone()` / `redone()` - one step (none while a save is queued or runs,
  `canStep`); the document goes to the step's view
  MEASURED AGAINST THE WRITTEN FILE (`contentAt`): what the file holds as
  the view has it is not pending, the rest is. "Holds" is read through the
  VIEW's frames, as `documentObjects` reads the objects: an item the file
  keeps at a local pose under a frame the view moved stands elsewhere, so it
  stays an entry (a save under a moved frame, then an undo of the move -
  found by the "undoing everything" property). The view's OBJECTS are part
  of that reading too: a station only a pending object of the view names
  (one the rule started) is in it, so an object the view seats there
  counts as moved, never as the file's copy in its old station - which
  would leave the view's station empty and the object in a station the
  frames lack (an undo across a save of a restore, a redo after a station
  move; found by the station-rule property). A save that lands after a
  frame moved prunes the same way. A step marks the station poses as the
  draft's to keep (`stationsRecorded`) only when a
  frame both views carry differs: a station the rule started or dropped
  is no moved station. A step that carries codes (a settle's) sets their
  saved texts too, under the rule of `settleApplied` above, and the step
  it leaves for the way back carries the codes it set.
- `restored({ objects, deleted, needsNoGps?, details?, stations?,
createdStations?, handMadeStations?, frames?, order?, deletedStations?,
rerun?, what, newStationIds? })` - a draft's work,
  already filtered by the page's rules, as one step to undo. In order: the station poses (each named
  station's frame takes its pose, `stationsRecorded` set); the CREATED
  stations' whole frames the document lacks (a draft keeps them, so a
  reload brings a pin's station back with it); then each object - in its
  own station when the document carries it and it fits there, else seated
  by the station rule under its minted id (`newStationIds[i]`, one per
  object, minted by `prepare`). `rerun` (work carried into a tour just
  opened) seats every object afresh by the rule: the stations they named
  were another document's. The stations left emptied go as for a move.
  Then the stations edited, added, deleted or reordered there (`frames`,
  `order`, `deletedStations`, a draft that recorded a station's edit):
  each recorded frame replaces the document's frame of its id AT THE
  DOCUMENT'S POSE (the opened file's, or the poses' record's - a frame is
  recorded for an edit beyond its pose, so a file moved on another device
  keeps its move) or is added whole (one whose story names an asset
  the written tour lacks is skipped); each deleted station no restored
  object names goes (a written one joins `deletedStations`); and the stations
  follow the recorded `order`, those it does not name after them (no
  order: the opened file's, then the added ones). An item the draft holds
  both free and in a story (a tab closed inside its move) stays in the story
  alone: the free one goes like one of the draft's deletions, since no file
  may hold an id twice. That is asked after the deleted stations went, so an
  item moved out of a story whose station was then deleted stays. Stations the
  record does
  not name keep the opened file's version, title and all. The ids of
  `handMadeStations` the restored tour carries join `handMade`.
  A record without these fields (written before stations were kept
  whole) restores as before. Every frame a restore brings - recorded or
  created - is checked against the tour it is restored into: one whose
  story needs an asset the tour lacks (`stepRequiredAssetIds`: a picture
  a long text body names is not needed) is left out (its objects are seated
  by the rule), since the format refuses it and every later save would
  fail.
- `saveStarted({ generation })`, `saved({ generation, written,
appliedDeletions, stationsAtStart, inPlaceAt? })`, `saveEnded({ generation, error? })`
  - a rebuild queued, landed (the written file replaced; `pendingAfterRebuild` keeps what the
    write did not carry; the written frames replace the document's unless one
    moved while it ran), and ended. Each names the open it began on and is
    ignored for another. `inPlaceAt` (the desktop's in-place write: the
    history position of the view the save's snapshot took) becomes
    `save.inPlaceAt`; without it (a download, the phone's Finish) that is
    null.
  - An item the written file holds free and the document no longer does (moved
    into a story, or deleted, while the write ran) becomes a pending deletion,
    as if the file had held it all along. No file had it when it left, so
    nothing noted that before; without it the item stood twice, which no save
    can write, or came back though deleted. The rule covers every write that
    lands: in place, a download and the phone's Finish
    (`tour-document-save-meanwhile.test.ts`).
  - The caller lands no `written` that lacks a file of the written tour which
    the document uses by then (`leftOut` of `tour-document-save.ts`): the
    document would name a file its tour lacks, and every later save would
    throw. The reducer does not check it.
  - The draft hears of such a deletion by `followSave`
    (`tour-document-draft.ts`).
  - A station started while the write ran keeps its place among the written
    ones.
  - The `written` it replaces joins `writtenBefore`.
- The page's save slot (the desktop page, `editor/edit-main.ts`):
  `saveClaimed({ by })` (it also takes a due `resave` on: a save claimed
  after a step writes the document as it stands then, or says why it could
  not - so a refusal never loops; a `"copy"` claim takes neither the
  resave nor the last error on: a copy writes another file, so the tour's
  own save stays due and its error stands; an `"open"` claim, the write of a
  linked tour's fetched bytes into the file its open asked for, likewise),
  `saveReleased({ error? })`, `saveQueued({ queued })`,
  `saveBuilt()`, `saveDelivered({ inPlace, name })`, `saveLimited({
largeTour?, cannotSave? })`.
- The phone's Finish on the same slot (`creator-finish.ts`, through
  `creator-document.ts`): it claims the slot as `"explicit"`, reports
  `saveProgressed({ progress })` (`{ kind: "reading", bytes }`, then
  `{ kind: "rebuilding", done, total }`; ignored while nobody holds the
  slot and for the value already held: the state stays the same object,
  though Redux still calls every subscriber on that dispatch - the
  Finish's whole-percent gate, `createProgressGate` in
  `finish-status.ts`, is what saves the wake-ups), and releases it. `save.progress` is cleared by every
  claim and by the release, and kept with the slot across `opened` and
  `closed`. `finishWaitsChanged({ waits })` sets `save.finishWaits`, the
  phone's Done waiting for the code being measured: its own field, not
  `queued` (the desktop's Save behind the autosave); it never changes
  `status`, and like the slot it is kept across `opened` and `closed`
  (the page clears it). Covered by
  `tour-document-save-status.property.test.ts`.
- The 3D editor's station edits, each ONE step (refused, changing nothing,
  before an open, for an unknown station or item, or for a value the
  format refuses - the page asks the exported guard first and says why):
  - `storyAdded`, `storyRenamed`, `storyDuplicated` (the story right
    after itself, "... copy" shortened to the story title's 80 code
    points, every child under the new id the page gives, its choices'
    jumps going to the copies, a picture naming the same image file as
    the original on purpose: a save keeps every file a block names, so
    deleting either story leaves the other's picture; refused whole for
    a missing, taken or shared new id), `storyDeleted`, `storyChildAdded`
    (at the story's end, or before its child at `at`),
    `storyChildDeleted` (which prunes the `goto`s that led to the child) - one
    history entry each and a draft write; the maths is `tour-story-edit.ts`,
    and `story-commands.property.test.ts` holds that after any sequence and
    its undos the writer accepts the document and a draft reload equals it.
    `stationEdited` with `storyAdvance` sets how a story's block moves on.
    `storyFile` gives a story block another file (an asset the tour lists of
    the block's file kind, `block-file.ts`; a video's poster replaced or
    removed); refused `storyFile` otherwise. `storyStep` replaces a story's
    choice or quiz of that id whole (`withStoryStep`); refused `storyStep`
    when no such step is held or the format refuses it. `storyPose`
    (`{ block, pose }`) sets a story entry's pose in the station's frame
    in place (`withStoryPose`, its order kept); refused `storyPose` when
    no story holds that block or the pose is beyond the format's reach.
  - `storiesPasted({ copies, what })` - several `storyDuplicated` copies,
    each with `toStationId` (the station it goes into) and `after` (the
    story it follows there; absent: after that station's last story), as
    ONE undo step (a Paste of copied stories); any copy that cannot be
    made, or an empty list, refuses the lot.
  - `childrenMoved({ moves: [{ id, to }], what })` - several `childMoved`
    moves applied in order as ONE undo step (a Paste of a cut); ids are
    kept; any move refused, or an empty list, refuses the lot (state
    unchanged).
  - `childMoved({ id, to, what })` - an item of a station moved inside it
    (a free item into a story and out, an entry between stories or within
    one, a story among the stories) or onto another station (`{ place:
"station", station }`: both frames and the item's object record in the
    same step, the item standing at that station's centre, a whole story
    keeping its entries' offsets; an automatic station it empties goes, as
    `withoutEmptied` says), one history entry. A free item that stays free
    keeps its own record, with its new station and world place, and its
    viewpoint or aim point as the move left it. Counted
    by `changeCount` as the frames and records it changed: a free item
    onto another station is one change (its record), a story two (both
    frames). The rule is
    `station-children-moves.ts`, asked through the exported guard
    `childMoveChange(state, id, to)` (`moved` with `answers` and `floored`,
    `stations`: the one or two stations after it, `unchanged`, or
    `refused` with the rule's reason or `unsaved` (never for a move onto
    another station: there the item stays a record or in the frames): a free
    item naming a file the tour on disk does not hold yet, whose story
    frame a draft reload could not read). "On disk" is the file a reload
    opens: the one written in place once such a write arrived (its files
    are `save.inPlaceAssets`, named by `saveDelivered`, not when the save
    is built: a write still running or one that failed does not count),
    else the opened one. A download leaves the file on disk where it was:
    it neither counts a file as saved nor forgets the last write in place.
    `freeItemUnsaved(state, id)` says the same for one
    free item, so the tree's drag and the inspector offer it no story. A free item leaving is deleted
    as an object (a tombstone when the file holds it); one arriving is put
    as an object at the world place its pose gives, a tombstone of its id
    withdrawn. Tests: `tour-document-child-move.test.ts` (undo, redo, a
    draft reload) and `tour-document-child-move.property.test.ts` (random
    moves keep the tour readable and every id once; undoing all of them
    gives back the tour exactly; `tour-document-child-move-kinds.test.ts`:
    every kind in every story view moved out and read back strictly, a
    model with and without a size, and the `unsaved` refusal).
  - A free item's place among the free items is not kept by a draft
    reload: the format keeps the file's order (`tour-story.ts.md`), but
    the draft records no order for free items, so an item a move took out
    of a story can come back at another place among them - the tree then
    lists the station's free items in another order after a restore.
    Nothing reads that order (they all stand in the world at once).
  - `stationEdited({ stationId, edit, what })` - a station's title, found
    radius (`isStationRadius`, 2 m to 300 m inclusive; the preload radius
    follows at twice it, `preloadRadiusM`), description or card image
    (`StationEdit`; `image: null` clears it), by `stationEditChange`'s
    rules: a title of at most 80 characters (`checkTourTitle`, blank
    clears it), a description of at most 2000 (`checkTourDescription`),
    an image that is a photo of that station or an image asset, a story
    character (`character: StationCharacterEdit { block, view?, advance?,
facingDeg? }`): his block's view (one of `TOUR_BLOCK_VIEWS.character`),
    the advance of every step showing him (`tap` or `lineEnd`), his rest
    rotation turned to face a heading (`facingRotation`, his place kept);
    a block that is no character of the station is refused; a text of a
    block its story shows (`storyText: StationStoryTextEdit { block,
field, value }`, `withStoryText`): a key of the format's
    `TOUR_BLOCK_TEXT_RULES` for the block's kind, trimmed, checked by
    `checkTourBlockText`, a blank one removing an optional text; refused
    for a block the story does not show (a free block is the world
    view's), a field the kind has not, a text over its cap, a needed text
    emptied, or a declared character's name. Any
    station the next write carries is edited, a written one no frame
    names (it follows its items until a write prunes it) too: it becomes
    one of the document's frames (`framesHolding`), and any other emptied
    one stays unlisted (`framesToList`, as for a delete, a reorder and a
    copy).
    An edit that leaves an emptied station with nothing of its own (its
    radius, a title set and then cleared) does not list it
    (`withoutEmptied`): the next write leaves it out and a reload from the
    draft does not list it, so the live document does not either; such an
    edit of a station no frame lists changes nothing.
  - `stationAdded({ at, stationId?, what })` - an automatic station
    (`automaticStationFrame`) at a point on the globe, UNTITLED (the tree
    names it by its number, so a reorder or a delete never leaves two
    stations under one name nobody typed), joining `handMade`; `prepare`
    mints the id, a taken or malformed one changes nothing.
  - `stationDeleted({ stationId, what })` - the station with its items
    (each deleted as `deleted` does); a written station joins `deletedStations`. The tour's last
    station is refused (`stationDeleteRefusal`: `missing` or `last`). The
    other stations stay listed as for a reorder (`framesToList`).
  - `stationsReordered({ order, what })` - a permutation of the stations
    `manifestNow` carries; anything else (or the same order) changes
    nothing. A written station no frame lists and nothing stands in any
    more (an emptied automatic one, which the next write leaves out) stays
    unlisted (`framesToList`, shared with `stationDeleted`): listed back
    as a frame, its place in the order put the items moved out of it
    ahead of their new station's own, where a reload from the draft puts
    them after. A delete of another station listed it back the same way
    until it shared the rule.
  - `stationsPasted({ copies, what })` - several `stationDuplicated`
    copies, each with `after` (the station it follows in the order and
    stands beside), as ONE undo step (a Paste of copied stations); any
    copy that cannot be made, or an empty list, refuses the lot. The
    three folded edits (`childrenMoved`, `storiesPasted`,
    `stationsPasted`) share `foldedSteps`.
  - `stationDuplicated({ stationId, newStationId, newItemIds, createdAtIso,
geo?, after?, what })` - a copy inserted after the original (after
    `after` and beside it when given) (any station the
    next write carries, as for `stationEdited`), titled `<title> copy`
    (the original's title shortened so the copy's fits 80 characters,
    `copyTitle`), its card image kept when it names a free image asset (`freeImageAssets`) and
    dropped when it names the original's photo (the copy holds another),
    at `duplicateStationGeo` (twice the found radius plus 5 m
    east, so the two preload rings never overlap) or `geo`; each item is
    copied under its new id at the same local pose (`rigidlyMoved`), a
    photo naming `content/<new id>.<ext>`, and its stories under
    new ids, every child and the `goto`s naming one with them (ids are
    one namespace across the tour); a child of the station without a fresh
    new id refuses the copy. `prepare` mints the station id and the time; the
    page mints the blocks' ids (it copies their pictures first). An original the frames do not list back (`framesToList`: an
    emptied automatic station, which the next write leaves out) stays
    unlisted, and the copy takes its place in the shown order. It once
    listed the original back so the copy could stand after it; a later
    reorder then ordered the items moved out of it ahead of their new
    station's own, which a reload from the draft cannot give back
    (`tour-document-stations.test.ts`, "is edited and copied like any
    other station", pins the new rule).
  - `objectDuplicated({ id, newId?, createdAtIso?, what })` - an item's
    copy 1.5 m east (`duplicateItemGeo`) or at `geo`, same height and
    facing, in the same station; a copy its station cannot carry
    (`objectFits`) is refused, changing nothing - it is never re-seated.
    A captured photo's copy takes the record `addedAssets` holds for
    the photo (a smaller file, `assetOptimized`), not its inline
    `imageAsset`, which keeps the old path: its entry gets the new
    file's extension and size (also for `stationDuplicated`).
  - `itemsGrounded({ items: [{ id, alt }], what })` - several items' new
    altitudes ("put on the ground", the page measures the ground) as one
    step; an unknown id refuses the whole step. They stand on the
    ground then: one that was pushed into it loses its `groundM`, also
    where its altitude is the given one already. An item with `byHand` got
    a typed height: it keeps its depth as in a move (`posedInGround`).
  - `folderMoved({ stationId, folderId, pose, what })` - a plain
    folder's new pose in its holder (its station or the folder around
    it), as one step: its items move rigidly with it and keep their
    poses in it (written ones follow the frame's folder by themselves;
    those with an entry are moved through the old and the new folders).
    Raised where they stand, they come out of the ground
    (`posedInGround`): each whose `groundM` changes gets an entry, and
    the draft its record, before the settings record with the folder.
    Refused (the same state): an unknown station or
    folder, a pose the format would refuse (`parseTourLocalPose`), an
    unchanged pose, or one that takes any of its items past the
    station's bound. An item moved on its own (`moved`) keeps its
    folders and changes only its own pose in them.
  - `folderScaled({ stationId, folderId, scale, what })` - a plain
    folder's new scale, as one step: its whole group grows about its
    origin, each item keeping its pose in it, so it stands that much
    further out and is drawn that much larger (a scale of 1 is written
    as none). Refused (the same state): an unknown station or folder, a
    scale out of the format's bounds (`TOUR_FOLDER_MIN_SCALE` to
    `TOUR_FOLDER_MAX_SCALE`), an unchanged scale, or one that takes any
    of its items past the station's bound. It and `folderMoved` share
    one reframing of the folder (`folderReframe`).
  - `folderPivotCentred({ stationId, folderId, what })` - a plain
    folder's pivot put at its items' centre on the ground (north and
    east; its height, turn and scale kept), as one step in which nothing
    in the scene moves: its own folders get the pose that keeps them
    where they stood, its written items are written relative to the new
    pivot. No step (the same state): an unknown station or folder, a
    folder with no items, a pivot there already, or a pose the format
    would refuse or that takes an item past the station's bound.
    `folderPivotIsCentred(state, stationId, folderId)` tells the first
    of those no-steps from the others: whether the pivot stands at its
    items' centre already (false for a centre the format would refuse).
  - `folderGrouped({ folderId, title, ids, what })` - items of one
    station grouped in a new plain folder at their centroid, turned like
    the station (yaw 0), titled by the creator (`folderTitle`); every
    item keeps its world pose and names the folder. Refused: a
    `groupRefusal` (`tooFar` among them), a taken id, a title the format
    refuses.
  - `folderUngrouped({ folders: [{ stationId, folderId }], what })` -
    the folders taken apart, in order, as ONE step (one undo brings them
    all back): each one's items and its own folders go to its holder,
    each where it stood (`withoutFolder` with lift). Refused, all or
    none: an empty list, a folder named twice, `ungroupRefusal` for any
    of them (checked against the tree the earlier ones left).
  - `folderDuplicated({ stationId, folderId, newIds, createdAtIso?, what })`
    - a copy of the folder right after it in its holder, 1.5 m east in
      the world (`duplicateItemGeo`, turn and scale kept), with every
      folder and item in it copied: `newIds` maps each of their ids to a
      new one (the page mints them; each must be given, free in the tour
      and distinct; a key for anything not copied, such as a folder
      above the copied one, is ignored, so no copy names a folder the
      tour lacks), the copied items naming the copied folders, a photo's
      picture under its copy's id (`copiedObject`), a titled folder named
      "<title> copy" (within the format's 80 code points; an untitled one
      stays untitled). One step. Refused: an unknown folder, a missing,
      taken or repeated new id, an item the copy would take beyond its
      station's reach.
  - `clipboardPasted({ toStationId, shiftM?, objects: [{ id, newId }], folders: [{ stationId, folderId, newIds }], createdAtIso?, what })`
    - the editor's Paste (`editor/clipboard.ts` says what is pasted):
      copies of the notes and plain folders into the station
      `toStationId`, the notes first, each in the order given, as ONE
      step however many there are (a single one is that copy's own step).
      Into a note's or a folder's own station it is the copy Duplicate
      makes (`objectDuplicated`, `folderDuplicated`). Into another one,
      a rigid move: the copy keeps its pose in its station's frame
      (`rigidlyMoved` for a note, which goes to the station's top, out of
      any folder; a folder keeps its pose composed through the folders
      that held it, goes after the station's own children as a top-level
      folder, and its items keep their poses in it). A rigid move keeps
      every local offset, so a copy fits the target's bound wherever its
      original fits its own: no fallback place is needed. The new ids
      follow `folderDuplicated`'s rules. A nested folder pasted out of
      the folders around it takes the product of their scales and its
      own as its scale (`pastedFolderScale`), so what it holds keeps its
      place and size. `shiftM` (m, none: 0) moves every copy that much
      further east, a folder's with all it holds, for a repeated paste
      into the same station (`editor/clipboard.ts` sets it); a copy it
      takes past its station's bound is refused. Refused, all or
      nothing: nothing to paste, a shift that is not a finite distance of
      0 or more, an item or a folder named twice, a story's entry, an
      unknown item, folder
      or station, any refused copy; into another station also a note its
      folders resize (their scales multiply to other than 1: out of them
      it would change size) and a folder whose scale product lies past
      0.1 to 10 (`clipboard.ts` says both first, with reasons).
  - `objectsFoldered({ ids, folderId, what })` - items into the folder
    `folderId` of their station, or (null) out to the station's top,
    each keeping its world pose. Refused: `objectsFolderRefusal` (an
    unknown item, a folder its station lacks, a pose in the folder past
    the format's bound); a move that changes no item's folder is no step.
  - `folderRenamed({ stationId, folderId, title, what })` - the title;
    a blank, over-long or unchanged one is refused.
  - `folderDeleted({ stationId, folderId, what })` - the folder with its
    folders and every item in them (a written item gets a tombstone);
    the page asks first.
  - `folderReordered({ stationId, folderId, index, what })` - a folder at
    its station's top put at `index` among the station's top-level
    folders (the tree's drag of a folder row); nothing moves. Refused: an
    unknown folder, a folder inside another, an index that is no whole
    number from 0 to the last folder, its own place.
  - Each folder action is one undo step (a redo gives back what it did).
    Those that change a frame's folder tree (group, ungroup, move,
    reorder, rename, delete, the pivot's centring) set `framesRecorded` so the draft records
    the frame; `objectsFoldered` changes only items, which the draft
    carries through their entries (each names its `folder`).
  - Which have a page: group, ungroup, `objectsFoldered`, rename and
    reorder (the tree, `folder-commands.ts`); `folderMoved` and
    `folderScaled` (the gizmo and the folder's inspector, through the
    session's `moveFolder` and `scaleFolder`); `folderPivotCentred` (the
    inspector's "Pivot to centre", `folder-commands.ts`); `folderDeleted`
    and `folderDuplicated` (Del and Duplicate on a folder, the delete
    asked first, through the session's `deleteFolder` and
    `duplicateFolder`); `clipboardPasted` (the Edit menu's Paste and
    Ctrl+V, through the session's `paste`).
  - `blockNumberSet({ id, field, value, what })` - a block's size: the
    field its placement row's `size` extent names
    (`placement/placement-rows.ts`), a placed model's `sizeM` (0.05 m to
    500 m) or a picture's `widthM` (0.05 m to 50 m), within the row's
    bounds; any other field, a block whose row has no size, an unknown id
    or a value out of bounds changes nothing. An item in the ground shows no
    less of itself when it is made smaller (`resizedInGround`).
  - `fileUsesDeleted({ assetId, what })` - the shelf's delete of a file
    in use, in one step, by how each block names it (`fileUsesOf`,
    `file-uses.ts`): the free items and story entries made of it deleted
    (an emptied automatic station goes too), the ones only mentioning it
    (a narration, a poster, a character's voice) without that field, a
    station's card image of it cleared, the tour's cover of it removed. Refused, unchanged, while a long
    text shows the picture inside its words or a character declaration
    is drawn with it. A file nothing uses changes nothing.
  - `fileReplaced({ from, to, what })` - "Replace everywhere": every
    reference to `from` names `to` in one step (`withFileSwitched`): the
    items made of it, the mentions, the `asset:` targets of a long text,
    a station's card image, the tour's cover; a free picture's record follows,
    and a replaced video's own poster becomes `poster` when one is given
    (it must be a listed image). Refused,
    unchanged, for the same file, a `to` the tour does not list, a file
    of another kind, and a file a character declaration is drawn with.
  - `fileUsesOf(state, assetId)` (a reader) - the places naming a file,
    by how: `own`, `mentions`, `inline`, `cards`, the names of the
    `characters` drawn with it and `cover` (the tour's cover shown). It
    reads `fileUsesAll(state)`, one walk for every file, which the shelf's
    "Used in" count also reads; `fileUseCount(uses)` is the count of places
    (the cover one place). The walk reads the characters as they stand
    (`state.characters`), so one declared since the last save counts.
  - `characterFileUses(all, character)`: the uses of a character's files
    together (the shelf's one entry per character): each place once, his
    own declaration left out, another character drawn with the same file
    kept.
  - A free picture's `imageAsset` is read from its file's record as it
    stands (`documentObjects`), so the shelf's swap to a smaller file
    never leaves a stale copy in the picture (a captured photo keeps its
    own record).
  - `moved` with `newStation: true` - "Move to a new station": the item
    starts a station of its own where it stands, even within its own
    station's radius.
- `newStationArmed({ armed })` - "New station here" armed or disarmed
  (D8); no edit.
- `closed()` - the tour is gone without another opening: back to the
  initial state, `generation` + 1, the save slot kept as for `opened`.

Names adjusted from the coordinator's list: `deleteUndone` is not an
action - an undo of a delete is `undone` (the whole document's history),
and the phone's toast-only undo is the phone adoption's decision; the
save is three actions because a write is queued, lands, and ends at
different times (a walk's move lands only after the page wrote both files).

- The codes (debug-captures plan M3a). Each change of the book names the
  code in hand after it (`hand`), whose text wins for its own code
  (`withHand`); `creatorCodes` takes the hand from the same action:
  - `codeTaken({ level, measurement })` - taken in hand (a measurement, or
    a kept reference with null; no level: the hand empties, the book stays);
  - `codeTakenFromDraft({ level })` - a draft's level into the empty hand,
    at the text the page gives (its live text where it has one);
  - `codeLetGo({ levelId })` - nothing in hand: that code's measurement
    goes and its text falls back to the zip's;
  - `codeMeasurementDropped({ levelId, hand })`, `codeSaved({ level, hand
})`, `codesRestored({ levels, hand })` (`withDraft`: live work wins,
    judged against the hosted texts as they stand), `codesFinished({
written, hand })` (the hosted texts enter the book);
  - `codesForgotten()` - a tour's close: the book goes;
  - `levelsArrived({ session, texts })`, `levelsUnreadable({ session })`,
    `levelsCleared({ session })` - the open `session`'s levels: arrived,
    unreadable (texts null), none yet. An older open's answer is dropped,
    a newer one's replaces them; either order with `opened` holds them.
  - `levelsParsed({ session, levels })` - the same open's levels as they
    parsed (`{ id, level }` in the zip's order; null: none), under the
    same session rule (plan M3b): the viewer's level source, the
    numbering's order and the hosted poses the codes read. A newer open
    starts with none; within one open the texts and the parse land in
    either order, each keeping the other.

## Selectors and pure rules

- `selectTourDocument(root)` - the slice in a store's state.
- Re-exported from `tour-content.ts` for the pages, read-only:
  `isCapturedPhoto` and `ownedAssetIds` (the pictures that own their image asset), `folderChains` (each plain folder's chain from its station, outermost first), `folderChainOf` (the chain around one child). A page reads
  them here, never from `tour-content.ts` (the boundary rule
  `document-rules-through-tour-document`).
- The codes: `documentCodes(state)` (the book, in order),
  `codeSavedText(state, id)`, `codeLiveText(state, id)` (`liveText`
  against the hosted texts as they stand), `levelsToWrite(state)` and
  `levelsNotHosted(state)` (the two baselines kept apart: `finished ??
hosted` for a Finish, `hosted` for the draft), `levelsInFile(state)` (that
  first baseline, by id), `hostedLevelTexts(state)`
  (a map, the same one until the levels change; null before they arrived
  or after a failed read), `hostedLevels(state)` (the parsed levels by id
  in the zip's order, the same map until they change; null before they
  arrived) and `hostedLevelsUnreadable(state)`.
- `documentObjects(state)` - the objects now (`authoringObjects` over the
  written tour with the frames), each with its entry; `hosted` is whether
  the written file holds the object, wherever the frames put it. Computed
  once per state (a `WeakMap`), so the same state answers with the same
  array: readers never change it. AR asks for it several times per frame.
- `manifestNow(state)` - the manifest the next write starts from: the
  written tour with the frames (`withFrames`), each station's card image
  as shown and written (one whose picture is gone - a deleted or moved
  photo - is none, and comes back with an undo, as the cover does), the
  setting (`withNeedsNoGps`) and the details (`effectiveDetails`).
  `withFrames`' rule for a written station no frame names: it follows
  unless `deletedStations` names it - a bare one always (its items keep
  their home, and a write prunes it once they are gone), one that keeps
  itself (`keepsItself`) only while an object of the document still
  stands in it, so a station added, saved and undone is gone rather than
  kept by its own title. Such a station loses its routes to a station
  `deletedStations` names: a delete prunes only the stations it lists, so
  a written station its items left kept its `next` to a station deleted
  afterwards, and the format refuses that tour. A frame the file lacks is kept while an edit
  names it, it keeps itself (a station added or copied here), or it is a
  bare empty station of the tour as opened (`bareEmptyStations`: nothing
  else would keep one, so its delete, saved, then undone, brought nothing
  back) or one added by hand (`handMade`); `keptBare` is the two.
  Not for a bare empty station only a later write held (added,
  its title cleared, saved): its delete, saved and undone, stays gone.
- `stationImages(state)` (module-private) - the images each station's
  card may show, by station id: a photo of that station as the document
  holds it, or a free image asset (`freeImageAssets`). One pass over the
  objects per call. `fileUsesAll` counts a card only where this admits
  it, so "Used in" names the cards a save writes.
- `freeImageAssets(state)` - the image assets a cover,
  a station's card, a station kept bare by its card (`withoutEmptied`,
  and `withFrames` through `keptStationsOf`'s `images`, so such a
  station is also written) and a duplicated station's card may name: the written tour's that are
  no captured photo's own, and the pictures brought in this session that
  are none either. One list, so a file "Replace everywhere" puts on a
  cover or a card stays there in the next save.
- `stationEditChange(state, id, edit)` - `edited` with the frame to
  dispatch, `unchanged`, `refused` with the field the format refuses
  (`title`, `radius`, `description`, `image`, `character`, `storyText`),
  or `missing`.
  Tests of the character edit: `tour-document-characters.test.ts` (one
  undo step, a change, the saved tour read back by the format's parser,
  the refusals changing nothing); of the story texts:
  `tour-document-story-text.test.ts` (the same, per kind and field, and
  a property: any sequence of such edits saves a tour the format reads,
  every cap held, the free block untouched).
- `groupRefusal(state, ids)` - why the items `ids` cannot be grouped
  (`tour-folder-edit.ts` `FolderRefusal`): `notHere` for none, a repeat, a
  story, an unknown id or two stations; `oneLevel` when one stands in a
  folder already; `tooFar` when one would stand past the format's 10 km
  bound (per axis) of the new folder at their centroid; null when they
  can.
- `objectsFolderRefusal(state, ids, folderId)` - why the items `ids`
  cannot move into the folder `folderId` (null: out to the station's
  top): `notHere` for an unknown item or a folder its station lacks,
  `tooFar` for a pose in the folder past the bound; null when they can
  (an item already there is none). The reducer and the page's command
  share it, so the page says the reducer's real reason.
- `ungroupRefusal(state, stationId, folderId)` - why the folder cannot
  be taken apart: `gone` for a folder the station lacks, `tooFar` when a
  folder or an item it lifts into its holder would stand past the bound
  there (two poses within the bound can sum past it, with nested folders
  a file may carry); null when it can. Shared by the reducer and the
  page's command.
- `folderDropRefusal(state, dragged, onto)` - why the tree's drag may not
  drop `dragged` (an item, a folder or a story) onto `onto` (a folder, a
  story or a station): a story into a folder, a folder into a story,
  into itself or a folder inside it, into another folder (one level),
  an item into another station's folder; null when it may.
- `stationDeleteRefusal(state, id)` - `missing`, `last` (a tour keeps at
  least one station) or null.
- `documentFrames(state)` - every frame the next write carries, whole and
  in its order: what the record below is cut from.
- `storyItemIds(state)` - the ids of every item in a story of the document's
  stations.
- `recordedFrames(state)`, `recordedOrder(state)` and
  `stationsGoneSinceOpen(state)` - what the draft's settings record keeps
  when `framesRecorded`, measured against each of `filesToOpen`: the frames
  one lacks or carries otherwise beyond their pose (`sameBeyondPose`),
  never one alike in all - a restore over a file changed elsewhere then
  keeps that file's version of every station not edited here; the ids of
  `documentFrames` in order, only when a restore without them would
  order the stations otherwise (a reorder, a copy inserted mid-tour);
  and the stations of any of them the next write no longer carries,
  except one a write dropped as an emptied automatic station (bare,
  holding items in every file that carries it, no delete of it pending;
  a file's picture ids are read only for a station that is missing):
  it follows its items, as it does while their deletes are unwritten, so
  the offer never calls it "a station deleted".
- `sameBeyondPose(a, b)` - two frames alike in every field but `geo`, by
  data whatever their key order (`same-json.ts`): what "edited beyond its
  pose" means here and in the desktop's draft offer.
- `stationEditsBetween(before, after)` - the station changes beyond poses
  from one state to another, counted as `changeCount` counts them: what a
  restore says it brought back.
- `manifestToWrite(state)` - what a write would carry:
  `finishedManifest` (the Finish's own rule) over `manifestNow`, `placed`,
  `deleted` and `historyAssetIds`.
- `historyAssetIds(state)` - the assets the undo and redo steps' views
  name (their frames' steps and card images, their objects - a placed
  model's file - and
  their covers). Every write
  keeps them (`keepAssets`: this selector, the desktop's save snapshot,
  the phone's Finish), so an undo across a save finds a cover image the
  save would otherwise have dropped with its file; they go once the
  history no longer names them. The stations are the document's as they
  are, and a write assigns nothing. The creator's station HUD (`creator-stations.ts`)
  reads its stations from it.
- `historyStoryAssetIds(state)` - the part of `historyAssetIds` the
  undo and redo steps' story blocks name (`keepStoryAssets` of every
  write): kept even where it is a captured photo's own image, so a photo
  moved into a story that was then deleted keeps its file for the undo
  that brings the story back. A cover or card image does not keep a
  deleted photo's image.
- `historyTimingEntries(state)` - the read-along entries
  (`timing/<blockId>.json`, relative to the tour's folder) the undo and
  redo steps' long texts name, story or free. Every write keeps them
  (`keepEntries`: the desktop's save snapshot and the phone's Finish), as
  `historyAssetIds` keeps assets, so an undo of a narration's removal
  across a save finds its timing.
- `filesToOpen(state)` - the tours a reload may read a draft against: the opened
  one (a download leaves it on disk), `writtenBefore`, and `written` last.
- `createdStationFrames(state)` - the frames of the stations one of
  `filesToOpen` lacks: those this page created, and one a save dropped that an
  undo brought back. What the draft's settings record keeps whole
  (`tour-document-draft.ts`).
- `changeCount(state)` - each pending entry, deletion, changed frame
  (moved, renamed, a radius, a description, an image), station added that
  no object's placement accounts for, EMPTY station deleted (one holding
  items is counted by their deletes), one for a new order of the
  document's own frames, the setting and each detail field differing from
  the written file. A frame is compared by its data, never by the order
  its keys were built in (`same-json.ts`), so a station moved back is no
  change. An item moved between a story and the free items counts once,
  as its station's changed frame: its object record or tombstone is not
  counted again.
- `effectiveDetails(state)` - the cover only while its image is in the tour.
- `coverImageIds(state)` - the images the tour may show as its cover (its
  photos as they stand, its image assets that are no captured photo's own:
  a deleted photo's asset, still listed in the file written last, keeps
  no cover; `creator-document.test.ts`, "only the tombstones change"),
  and the pictures added from a file this session (so a cover replaced by
  a new file keeps showing); the assets are `freeImageAssets`.
- `detailsChange(state, form)` - a details form checked by the format's
  rules (`checkDetailsForm`), as both pages check it: `changed` with the
  details to dispatch, `unchanged`, or `refused` with the reason in words.
- `pinTextChange(state, id, text)` - a pin's new text by the shared rule
  (`pinTextEdit`: trimmed, never empty), as both pages shape the `edited`
  payload: `edited` with the object to dispatch, `unchanged` (the same
  text, or not a pin), `refused` with the phone's sentence, or `missing`
  for an id the tour does not carry.
  This (with `detailsChange`) is why a page imports no rule of
  `object-edits.ts` itself (`config/.dependency-cruiser.cjs`).
- `tourFieldChanges(state)` - `changeCount` less the objects': the moved
  frames, the setting and the detail fields not written yet.
- `viewOf(state)`, `picturesNeeded(state, view)` - for a page's undo: a
  step that brings back a captured photo the written file has no picture
  for needs the page's picture (a picture made from a file names an asset
  the tour keeps, and needs none).
- `framesOf(manifest)`.
- Module-internal (not exported: nothing outside the slice needs them, and
  the root dead-code check holds exports to their importers):
  `contentAt(written, view, keptBare)`, `withFrames(written, frames,
placed, deleted, deletedStations, keptBare)`, `bareEmptyStations`,
  `framesHolding`, `copyTitle`,
  `withNeedsNoGps(manifest, on)`, and the payload and history types
  (`TourHistoryStep`, `TourRestore`, `TourSaved`).
- `nextStep(state, which)` - the step an undo or a redo would go to (the
  desktop session checks its pictures before dispatching); the save status
  types `TourSaveStatus` and `TourSaveHolder` (the desktop page's save slot).
- `isDocumentEdit(action)` - the actions a draft follows (not `saved`, not
  `opened`); `settleApplied` among them, as one edit. An allowlist: every
  action that waits for the draft's answer is in it but `assetOptimized`,
  whose file the page's own files draft keeps (`draft-edit-gate.test.ts`).
- `isCodeChange(action)` - the code actions that change what a draft's
  codes record holds (the book's texts or the hand; plan M3b). Not
  `codesForgotten`: a tour's close must not empty its draft's codes.
- The rules the reducers keep, exported so a page asks first and says why
  in its own words (`editor-session.ts`'s refusals): `objectFits(state,
object)` (within the format's `TOUR_ITEM_MAX_OFFSET_M` per axis of its
  own station, or of the one its id stands in, and of the innermost
  folder it names there, where its pose is stored; FALSE for a station the
  document does not carry, a dangling id; true for an object no station
  holds yet, which the rule seats), `canPlace(state, object)` (an id the
  tour neither carries nor deleted, fitting; `placeRefusal(state, object)`
  names why not - `"deleted"`, `"exists"` or `"too-far"` - so a page
  says the actual reason) and `canStep(state)` (no save
  queued or running). The per-station test under `objectFits` is
  module-private.

## A step across an in-place save (D33)

The desktop's open drops every draft record of an id the file on disk
lacks, so a delete written in place and then undone was lost on a reload
(the tour editor plan's §28/§29 "P2"). The owner's fix (D33, §32): an undo
or a redo that crosses an in-place save writes the file in place again at
once. The slice says when; the page writes (`editor/edit-main.ts`
`resaveIfDue`).

- **The rule** (module-private `stepCrossesInPlaceSave(state, which)`): with
  `w = save.inPlaceAt` and `p = position` before the step,
  - an undo crosses when `w >= p` - it undoes an edit the in-place file
    holds;
  - a redo crosses when `w <= p` - it redoes an edit that file lacks;
  - with `w = "elsewhere"` every step crosses; with `w = null` (no in-place
    save of this open, or the last save a download) none does; a step that
    does not happen (nothing to undo, a save running) crosses nothing.
- **`elsewhere`**: a new edit made below `w` drops the redo that led back to
  the file's view (the file was undone across and its resave had not yet
  landed, or failed). No view on the history is the file's then, so every
  step crosses until a save lands.
- **Positions, not times.** A redo of an edit made after the in-place save
  and undone since crosses it too (the file lacks the edit): it writes at
  once where the autosave would have written a few seconds later.
- **`resave`** is set by the step that crossed and taken on by the next
  `saveClaimed`. A step during the write of an in-place save (after its
  rebuild, which an undo waits for) is measured against the view that write
  holds (`inPlaceWriting`, named by `saved`) as well as against
  `inPlaceAt` - the disk holds one of the two once the write ends - and is
  written once that save ends.
- **A download is no in-place save.** `inPlaceAt` is null after one, so no
  step crosses: a download cannot be rewritten silently. A tour whose saves
  turned into downloads ("Download instead") keeps the earlier in-place file
  on disk as it was; this page no longer writes it.
- **The file's view is named when the write ARRIVES**, not when the save is
  built: `saved` names it `inPlaceWriting`, `saveDelivered` (in place)
  makes it `inPlaceAt`, and a build whose write never arrived keeps its
  view in `inPlaceWriting` (counted only while a save holds the slot) so
  that "tap Save again", which re-delivers the same build, names it when
  it arrives. A refused or failed in-place write therefore leaves
  `inPlaceAt` at the view the disk still holds, and later steps are measured against
  the real file (the disk at view 1, an undo to 0 whose resave fails: a
  redo back to 1 writes nothing, and the undo after it crosses the file
  again; a new edit at 1 drops the disk's view, so its undo crosses too).
  The page also says a failed write: the status line's "Not saved yet -
  tap Save again" (the save built, not delivered), the in-place refusal
  toast, autosave paused, and leaving asks first (`beforeunload`).
- **The walk's move** names its position from its snapshot, taken when the
  move was built; no step can come between that and its commit (the Done
  dialog is modal).

## Invariants & assumptions

- **One copy of the tour.** A page reads the document through selectors and
  changes it only by these actions; it keeps no copy of its own (D29).
- **Undo is over the whole document**, station frames included, and is
  measured against the file as written now: an undo after a save puts back
  what that save wrote as a pending change (property-tested: an undo then a
  redo changes nothing; any sequence followed by undoing everything gives
  the tour back as opened, station order included - which also settles the
  M5a review M2 order deviation for the desktop: the frames in the history
  bring an emptied, pruned station back where it stood).
- **What the state writes is what the rebuild writes**: `manifestToWrite`
  is `finishedManifest`, the function `rebuildFinishedTour` itself calls,
  over the same inputs (property-tested against real zips, for a tour
  opened from a file with debug camera captures and without, and across a
  second save; neither write carries them). It is the
  same rule computed twice, not one call: the save does not read the
  selector, so the property is what holds the two together.
- Reducers are pure: each computes from a plain snapshot (`current`) and
  returns the next state; nothing reads a clock or a random source. A
  station id the rule may need is minted by the caller or the action's
  `prepare`, before the reducer.
- **Every object names one of the document's stations**, and no empty
  automatic station stays (property-tested over placements inside, on the
  edge of and beyond the radius, "New station here", moves, deletes,
  station moves, restored drafts, carried work, saves, undos and redos).
  The rule's values: each station's own found radius (25 m for the ones
  it starts; the radius itself is inside, a tie goes to the earlier
  station); a new station activates at 50 m. A radius that is not a
  positive finite number holds nothing. What would change a verdict: a
  different automatic radius moves the line between joining and starting
  a station by exactly that much, and nothing else.
- **The reducers keep the document's rules** (the r875 milestone review
  #3): a placement of an id the tour carries or deleted, a spot beyond the
  reach of a station it names, a station it names that the document
  lacks, an undo or redo while a save runs - each changes nothing, so a
  second page dispatching the same actions cannot break them. An unknown id
  or station changes nothing either, and NO edit changes anything before a
  tour is open (`written === null`): the setting and the details included
  (PR #644 review), since a history step recorded there is one no undo can
  take back - a step is measured against a written file. The one precondition the page alone
  owns is a photo's picture for an undo (`picturesNeeded`): Blobs are not
  state.
- **The history's cost** (review #9): each step copies the view - every
  station frame and every object in the world - so the history holds up to
  200 times the tour's objects. For the tours made today (tens of objects)
  that is kilobytes; at thousands of objects it reaches tens of megabytes
  and every edit pays an O(objects) copy. The threshold to revisit it
  (steps storing only what changed) is a tour of about a thousand objects.

## Examples

```ts
const store = createTourViewerStore();
store.dispatch(tourDocumentActions.opened({ manifest }));
store.dispatch(
  tourDocumentActions.edited({
    object: { ...pin, caption: "New" },
    what: "the text",
  }),
);
changeCount(selectTourDocument(store.getState())); // 1
store.dispatch(tourDocumentActions.undone());
```

## Tests

- `tour-document-folder-actions.test.ts` - the plain folders' actions
  (group, ungroup, move in and out, rename, delete, reorder, a folder's
  move): world poses kept (swept over folder yaw and offset), one step
  each with its undo and redo, refusals with their reasons (the 10 km
  bound too), the draft reload, the visitor's view, an item leaving its
  folder when it changes station, and a station's copy with nested
  folders.
- `tour-document-plain-folders.test.ts` - a tour's nested posed folders
  kept through open, edit, save and reload, and an item moved inside a
  far folder refused past the folder's bound though within its
  station's (swept over the folder's turn).
- `tour-document-codes.test.ts` - the hosted levels in both arrival
  orders with `opened`, an older open's late levels dropped and a newer
  one's replacing them, a failed read counting every saved code as new,
  the same map handed out; the codes taking no history step and surviving
  `opened`, `closed` and an undo; the hand's text winning. A settle as
  one step: its stations, their items and its code taken back
  by one undo and brought back by one redo; a code measured again since
  left as it is by the undo; no step for a settle that changes nothing.
- `tour-document.test.ts` - the step across an in-place save (D33: an undo
  of a written delete, an undo of an edit no save wrote or made after it,
  the second undo below the save, a download, a redo across and not, the
  file off the history, the claim taking it on, the position count), the
  open, pending by content, the same
  content put again as no step, undo and redo,
  the history bound, an undo after a save (the photo needing its picture,
  the emptied station coming back in its place), a station's frame moving
  its items rigidly, the setting and details, a cover following its photo,
  a restore as one step, the save status, an edit made during a save
  staying pending, a late save of another open ignored, the rules the
  reducers keep (each confirmed to fail with its guard turned off), a note
  pending after its station moved and it moved back, and what a pin's text
  would change (`pinTextChange`).
  "Every object belongs to a station": the found radius itself inside (and
  a micrometre beyond it outside), a station's own radius (5 m and 40 m),
  a tie to the earlier station and two that hold to the nearer, the new
  station's frame, "New station here" within a radius, a taken id and a
  dangling station refused, a move within, out of and back into a radius,
  an object outside its radius nudged (also inside another station's
  overlapping radius, which it then keeps out of),
  the station it left dropped, a delete dropping an emptied automatic
  station and its undo bringing it back exactly, the stations a title, a
  description, a card image asset (not an image of its own deleted photo), a
  step keeps, a placement during a save, a
  restore re-creating its created frames and seating a dangling object,
  carried work re-seated; a card image asset only an earlier view names
  among `historyAssetIds`.
- The save, a thunk against this slice: `tour-document-save.ts.md`.
- `tour-document-save-meanwhile.test.ts` - steps made while a write runs leave
  what the same steps leave when made after it landed: the tour the next save
  writes, the deletions, and every undo and redo from there. A table of the
  cases (moved into a story and out again, deleted, edited first, a new or a
  deleted story, a new station, a moved one, placed after the write began), a
  write that does not arrive or does not build, and random steps over two
  writes in a row.
- `tour-document.property.test.ts` - D33's rule against a model that reads
  the SET of edits each view carries (over random edits, steps, in-place
  saves, failed ones and downloads, and steps while an in-place write is in
  flight holding the slot: a resave is due exactly when a step undoes an
  edit the in-place file - or the write in flight - holds, redoes one it
  lacks, or that view is off the history); over random sequences of edits,
  moves, deletes, placements, station moves, settings, details, undos,
  redos and saves: undo then redo is identity; undoing everything gives the
  opened tour; `manifestToWrite` equals `rebuildFinishedTour`'s written
  manifest on a real zip, opened from a file with debug camera captures
  and without (no write carrying them), and again for a second save after
  the first landed. And the station rule:
  after every step of a random mix of placements (12.5 m steps, so inside,
  on the edge of and beyond the 25 m radius), moves, deletes, station
  moves, restores, carried work, saves, undos and redos, every object
  names one of the document's stations and no empty automatic station
  stays (its two shrunk counterexamples pinned as a named example - an
  undo across a save of a restore, a redo after a station move - each
  seen red with the view's objects left out of `contentAt`'s reading);
  from a tour whose stations carry any mix of descriptions and card
  images, no station a description or an image asset keeps ever leaves the
  frames or the written file; an undo of a placement
  gives the stations back exactly.
- `tour-document-parity.test.ts` - the phone's and the desktop's paths
  write the same tour and draft, the station rule included (a pin
  within a station's radius joins it, one beyond starts one, a move out of
  a radius and into another's, the only pin's delete dropping its
  station); "a pin that starts its own station" is a by-design row (the desktop lacks it until the 3D editor),
  and the harness accepts a by-design row on either page lacking the
  operation. The phone moves a station as its settle does (plan M3b):
  the move and its code's new text as one step, which one undo takes back
  as the desktop's undo of its move does (a row, seen red with the
  phone's undo skipped). Both pages' saves keep a tour's `qr/*.json`
  byte for byte (seen red with either page writing the level again).
- `tour-document-stations.test.ts` - the station edits, each red before
  its reducer existed: a title (trimmed, blank removes it, 80 characters
  taken and 81 refused), the found radius at 2 m and 300 m and just
  outside, a description (over 2000 refused), a card image of that
  station's photo or an asset (any other refused, null removes it), an
  unknown station, the shown photo's delete dropping the card image from
  the write and its undo bringing it back; an add (numbered title, kept
  though empty; a taken id and an undrawable point refused); a delete
  with its items as one step, an empty
  station's delete counting as one change (seen red with the
  `deletedStations` exclusion off), the last station refused; a reorder
  (anything but a permutation refused); a copy of a station (new ids,
  items rigidly, a photo under its own file; a story's children and their gotos;
  a long title shortened so the copy's fits 80 characters, counted in
  code points, and an image asset's card kept - seen red at 84) and of an
  item (1.5 m east, caption marked); a written station no frame names
  edited and copied (seen red: `missing`); a bare empty station of the
  opened file deleted, saved and undone comes back (seen red); items
  grounded as ONE step;
  a model's size at 0.05 m and 500 m and just outside; an item into a
  station of its own; a station the rule started counted once; and as a
  property: any order of station deletes leaves a tour the format reads.
- `tour-document-stations-draft.test.ts` - the settings record carries
  the stations edited here and a restore brings each edit back: a rename,
  an add, a delete, a reorder and a copy; only the
  edited frames, and an order only for a reorder or a copy inserted
  mid-tour; a recorded frame restored at the document's pose; a station
  deleted recorded, an automatic one a save dropped once emptied not
  (seen red with the exclusion off); a copied
  station's card image kept through the record (seen red with the
  record's image re-attach off); a frame whose story names an asset parses
  only against the tour; a deleted station an object still names stays;
  a created station checked against the tour it is restored into (a
  missing asset leaves it out; seen red); a record of the earlier
  format restores the poses as before.
- `tour-document.property.test.ts` also mixes the station edits (rename,
  radius, add, delete, reorder, copy of a station and of an item, ground,
  an item into a station of its own) into its sequences, and checks that
  any sequence (up to 40 edits, generated at full length: fast-check
  otherwise stops at 10) written to the draft's records and restored over
  the opened tour gives back the same `manifestToWrite`; an edit of a
  station a delete or a move emptied (its radius, a title set then
  cleared) does not list it again, as a reload does not.
- `tour-document-paste.test.ts` pins `clipboardPasted`: `shiftM` moves
  every copy that far east of the plain paste's (a note and a folder,
  into another station and into its own; swept over 0.5, 1 and 2 m and
  the target's heading 0, 90 and 179 degrees; 0 is the plain paste; a
  negative, NaN or infinite shift refused); a note into
  another station keeps its pose in the station's frame (swept over the
  target's heading 0, 90 and 179 degrees and 100 m and 5 km away), a note
  in a folder lands at the top, a folder (nested or not) lands as the
  station's last folder with its items' paths renamed and their local
  poses kept (swept over the folder's yaw 0, 30 and 179), a nested
  folder under resized folders takes their scale (outer 0.5 and 2, inner
  none and 1.5) with its note's local pose kept, the scale refusals
  (a note in a resized folder, a product past 10), into the own
  station it equals Duplicate, a multi paste is one step that undoes and
  redoes whole, and every refusal returns the same state.
  `tour-document-paste.property.test.ts` runs random sequences of up to 6
  pastes over 3 stations of random headings: ids stay unique, every
  folder an item names is its station's, each paste is one step, undoing
  them all gives back the tour as opened, every note copied into
  another station keeps its pose in the station's frame (the folder's
  scale random: none, 0.5 or 2), and at least 90 % of the generated
  pastes apply, those refused for a resized note left out of the count
  and pinned as refused (so the property is not passed on refusals).
- `tour-document.test.ts` also carries a placed 3D model (format minor 1)
  through a pin edit, its station's move and a save: its asset, its size in
  metres and its local pose come back exactly, and the write is at minor 1.
  The slice is kind-agnostic; this pins that it stays so.

## Narration (read-along timings and voices)

- State: `timings` (the read-along texts set here, by archive entry, `null` for none), `timingsWritten` (what the file last written holds for each). A voice is a file brought in (`addedAssets`, below), listed before the step naming it.
- `narrationEdited({ object, timing?, what })`: a free long text's narration changed as ONE step - its voice, whether it names its entry (`tourTimingEntryName(id)`), that entry's text.
  - Refused (state unchanged) when anything but the narration differs from the object as the document holds it, when the narration names an audio that is not an audio asset of the written tour or of `addedAssets`, when its `synthetic` is not a boolean, its `voiceCredit` is not in the stored form (`normalVoiceCredit`, `voice-credit.ts`: never blank, within the cap) or its `words` is anything but absent or `"sign"`, or when the entry is not the object's own.
  - An undo brings back the entry's text the step started from.
  - It is a separate `createAction` handled in `extraReducers` and merged into `tourDocumentActions`: one more case reducer on the slice made the slice's type too long for the compiler to write out (TS7056).
- `timingChanges(state)`: the entries set here that the written file does not hold, for an object not otherwise unsaved. `changeCount` counts each changed object once, so a new voice and its timing on one text count once.
- A duplicated narrated text keeps its voice but not the original's timing entry (`copiedNarration`).

## Files brought in (`addedAssets`)

- State: `addedAssets` - the assets of the files brought in here (a voice; a picture, a video, a sound or a model), each `content/<id>.<ext>` of its kind, the id the file's sha256. `manifestNow` lists the ones the written tour does not.
- `assetsAdded({ assets })`: lists them. No undo step and no change of its own (`isDocumentEdit` is false): the edit naming a file is the step, and an undo of it keeps the file listed, so a redo, or an undo after a save, still finds it. The bytes ride along until the tour closes; the rebuild leaves out of a save any asset nothing (and no history step) names.
  - Refused as a whole (state unchanged) when a path is not `content/<id>.<ext>` or its extension is not of the asset's kind; an asset the written tour or the list holds already is skipped.
- `objectAssetsHeld(object, held)`: whether every file an object needs (`tourBlockAssetIds(object, true)`) is in `held`; a captured photo carries its own.
- `restored({ ..., assets? })`: a draft's files are listed with its records, and a record naming a file held nowhere (the written tour, `addedAssets`, the draft's files) is left out - the format refuses it, and every later save would fail.
- `assetOptimized({ id, path, width?, height? })`: a smaller file replaces an asset's under the same id, so no item, narration or step changes. The record (path; an image's size, kept when none is given) changes in `addedAssets`, and is added there for an asset only the written file lists; `manifestNow` (`withAdded`) then lists the new record in place of the written one. `assetSwaps[id]` counts each swap, for a preview whose cache is keyed by id and for the save. No step and no draft write here (the draft follows its own files).
  - Refused (state unchanged) for an id the tour does not hold, a path that is not `content/<id>.<ext>` of an extension of the asset's kind, or a size that is no positive whole number. The record the document already lists counts as a swap too (new bytes in the same format), and so does swapping back to the original path.
  - `swapsWritten[id]`: the swap count whose bytes the written file holds, set by `saved` from the snapshot's `swaps`. `assetBytesPending(state, id)`: the id is in `addedAssets` and the written file lists it at another path or holds another swap's bytes - what the next save writes for it, and what the shelf's "use the original" rests on.
- Tests: `tour-document-assets.test.ts`, `tour-document-swap.test.ts`.

## Characters (`characterDeclared`, `characterRemoved`)

- The state holds `characters` (the tour's declared characters, opened
  from the manifest) and `charactersRecorded` (a declaration was edited,
  so the draft's settings record carries the list).
- `characterDeclared({ character, what })` adds one declaration as one
  undo step; refused (the state returned unchanged) for every reason of
  `characterDeclareRefusal`, checked against the image assets the document
  holds. `characterRefusal(state, character)` gives the sentence first
  ("No tour is open." before an open).
- `characterRemoved({ id, what })` removes one as one undo step; refused
  while an item (a story block or a free object) still names the
  character, because the format refuses a reference to an undeclared
  character. `characterRemoveRefusal(state, id)` gives the sentence.
- Both actions are created outside the slice and handled in
  `extraReducers`, like the later actions: one more case reducer in the
  slice makes its type too long for the compiler.
- The undo views carry the characters; `historyAssetIds` keeps their
  pictures; `changeCount` counts them; `manifestNow` writes them via
  `withCharacters`; a restore keeps only declarations whose files are held.
- Tests: `declared-characters.test.ts`.
