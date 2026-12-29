# tour-document-draft.ts

**Purpose:** what a page's draft writes when the tour document
(`tour-document.ts`) changes: the writes follow the STATE, not the
gesture. A page registers `followDocument` as a Redux listener (the
store's listener middleware, `createTourViewerStore`'s
`listenToDocument`) for the actions `isDocumentEdit` names; it runs
after the reducer, never from `store.subscribe`.

## Public API

- `TourSettingsRecord` - `{ needsNoGps, details?, stations?,
createdStations?, handMadeStations?, frames?, order?, deletedStations? }`
  (`stations`: `StationPose[]`, each station's `{ id, geo }`;
  `createdStations`: the whole frames of the stations a file lacks,
  `createdStationFrames` of `tour-document.ts`, absent when none;
  `handMadeStations`: the ids of the document's `handMade` stations it
  carries, absent when none, so an untitled station added by hand and
  holding nothing comes back from a reload instead of being dropped as
  emptied), the draft's settings record (`editor/editor-draft.ts`'s
  `EditorTourSettings` has the same shape). Every object belongs to a
  station from its placement on, and the objects' records only NAME it:
  the record keeps the frame, so a reload brings a pin's station back
  where it stood (`restored` puts it back before the objects).
  Once a station was edited, added, deleted, reordered or copied
  (`framesRecorded`), the record also carries `frames` (`recordedFrames`:
  the frames the opened or the written tour lacks or carries otherwise
  beyond their pose, whole, card image included; empty when none),
  `order` (`recordedOrder`: every station's id in order, only when a
  restore would not give that order by itself) and `deletedStations`
  (`stationsGoneSinceOpen`: the opened or written tour's stations it no
  longer carries, an emptied automatic one a write dropped excepted;
  absent when none): what `restored` needs to bring those edits back,
  since no object's record names them. A station edited only elsewhere
  is in none of them, so a restore over a file changed on another device
  keeps that file's version of it, and its pose.
- `TourDocumentDraft` - `DraftObjectWrites` (`draft-actions.ts`) plus
  `saveSettings(record, after?)` (the record whole; `after` as for the
  objects' writes), the optional
  `settingsUnsaved()` (true while the last settings write of the open
  tour did not land; absent reads as false), `saveFiles(files)`
  for files brought in (kept before a record names them; null when the tour
  closed meanwhile), `holdsFile(id)` for a draft that lets no record name a
  file it did not keep (the desktop's; the phone's writes the file again with
  the record), and `saveCodes(codes)` for
  a page that keeps a
  codes record (the phone's; the desktop measures no code and has none).
- `TourCodesRecord` `{ level, levels }` (plan M3b) - the codes a draft
  keeps: the code in hand (the page's, not the document's, so the caller
  names it) and `levelsNotHosted`, the hand's code among them; written as
  `draft-persistence.ts`'s `CODES_KEY` file. Built inside the module
  (`codesRecord(state, hand)`, not exported).
- `SETTINGS_KEY` (`"settings"`) - the record's file in a draft
  namespace, on both pages; `readDraft` skips it. Defined in
  `draft-persistence.ts` beside the meta whose rejection can name the
  record (`SETTINGS_REJECTED`), re-exported here.
- `settingsRecordText(record)` - the text a draft stores for a settings
  record (both pages write through it): `JSON.stringify` of the record
  as it is. Its `createdStations` and `frames` are already in the tour
  file's shape (a frame is a station with its story blocks, a step's
  `action` the file's own key), which `parseSettingsRecord` reads as the
  format reads a station.
- `storedFrames(text, list)` - the `frames` or `createdStations` of a record
  that reads, as its text has them: also those that did not read against the
  opened tour. Only entries with an id a station may carry.
- `DRAFT_PART_UNREAD` - the line both pages show when part of a draft did
  not read.
- `parseSettingsRecord(text, against?, onLost?)` - a stored record, or undefined
  when it does not read (a bad station pose or detail costs the record,
  never the objects beside it). `against` is the opened tour: what a
  story may name, its assets and its declared characters, resolves
  against it, and both pages read with it (without it, a frame naming
  either is lost). `onLost` hears what did not read, `record` once or
  `frame` for each frame (and a frame list that is none), never for no
  record: nothing is lost in silence, a page tells the author. The created frames and the `frames` are read
  one by one, in one pass, as the format reads a station: each as the
  only station of `against` (`parseTourManifest`, the whole tour, so a new
  tour-level declaration needs no change here; without free blocks,
  alone: a station names no other, so no frame depends on a sibling); of
  two under one id the first is kept. A frame that does not read is lost, and only it - the objects
  naming it are seated by the station rule as they come back. A `next`
  or a quiz `route` an older build stored is ignored by that reader, so
  it neither costs the frame nor survives the read.
  The format's reader drops a card image naming a captured photo not yet
  written (the probe holds no free blocks, and its assets are the opened
  tour's), so a well-formed `image` id of the record is put back on the
  frame it read from: a copied station's card showing its own copied
  photo comes back with it. `deletedStations` and `order` keep the
  well-formed ids, once each.
  A record without the newer fields reads as before.
  - The characters a frame may name are the record's own where it has them, not
    those of `against`: one declared since the open stands in the record alone.
    They are taken as a restore takes them (`restoredCharacters`): one whose
    picture the tour lacks is left out and costs the frames naming him only.
- `changedStations(wanted, against)` - the ids of `wanted`'s stations
  whose pose differs from `against`'s (by data, whatever its key order:
  `same-json.ts`); none without an opinion, none for a station `against`
  does not carry.
- `settingsRecord(state)` - the record as the document holds it: the
  details only once `detailsRecorded`, the station poses (every station's,
  in the document's order) only once `stationsRecorded`, the frames, the
  order and the stations gone only once `framesRecorded`
  (`recordedFrames`, `recordedOrder`, `stationsGoneSinceOpen`).
- `followDocument(draft, before, after, pictureOf, hands?)` - issues each
  id's writes for its change of standing against the written file (an
  entry, a tombstone, or nothing) and, in the order the invariants below
  name, the settings record when
  it changed or when the draft says its last write did not land
  (`settingsUnsaved`): a refused write is written again by the next edit
  of any kind, so a station only the record holds (one a placement
  started) is not left missing while later objects name it; then the
  codes record when it changed (only with a
  `saveCodes` and `hands`, the code in hand before and after). Writes
  nothing when `before` and `after` belong to different opens
  (`generation`).
- `followSave(draft, before, after)` - the draft follows a save that landed (the
  states around `saved`): the settings record when it reads otherwise against
  the new file, when its last write did not land, or when a tombstone below
  needs it (the write that first had the item in the story may still be on its
  way); then a tombstone for each
  deletion the landing noted (an item that left while the file holding it was
  built), waiting for the settings. The tombstone of an item that stands in a
  story needs that settings write to have landed (`needs`): without the record
  that has it in the story, the free item of the file is all there is of it.
  Once a later step writes the settings the item is in both places, which a
  Restore puts right. Nothing for a save of another open. A write
  that does not land is said as any other; the save counts all the same. Both
  pages call it from the listener that runs `followDocument`, so its writes are
  issued before the draft moves to the saved file.
- `forgetStoryCopies(draft, offered, restored)` - after a Restore of the
  records `offered`: those of items the restored document holds in a story
  are forgotten. A tab closed inside a move into or out of a story leaves the
  item twice; `restored` (`tour-document.ts`) keeps the story's copy, and a
  free record left on the disk would come back once the creator deletes the
  item from the story. An item with a tombstone is left out: that write took
  the record away already, and it hides the file's free copy.

## Invariants & assumptions

- **The gestures' own writes, from the state** (`draft-actions.ts`):
  - now deleted, was not: `saveDeletion` (a tombstone removes the record).
    Also when it was deleted already and leaves a story in this step: the
    tombstone of its free place may have been left out (`followSave`), and the
    file's free item would come back;
  - now nothing: the record goes (`forgetObject`), and after a deletion the
    tombstone too (`forgetDeletion`). That note is back as the file has it,
    but its record is not always gone: a disk that refused the deletion keeps
    the one an earlier station's move wrote. The exception: when the written file lacks the id
    and an older file holds it, that is a delete a save wrote, taken
    again (a redo after the undo across that save), and the draft keeps it
    as a tombstone (`saveDeletion`), since a reload may open a file that
    still holds the object (a download is not in place);
  - now an entry: its record (`saveObject`, with the page's picture for a
    photo, `pictureOf`) unless the content is the same, THEN a tombstone
    goes - the record first, so an undo cut short leaves the object
    deleted rather than half restored. The tombstone goes
    when it was deleted here, AND when it was nothing and the written file
    lacks it: an undo across a save that wrote its delete (the save took
    the id out of the document's deletions but not the draft's tombstone,
    which a later restore would apply again). For a new object that is a removal of a key that is not
    there.
- **The order of an item and the settings.** An item in a story stands in the
  settings record, a free one in its own, so a tab closed between the two
  writes must find the item at the place it came from or the one it went to:
  - first the items that leave a story;
  - then the settings, when an item enters a story (by hand or by an undo) or
    an undo brings a station back, whose pose the record had lost;
  - then every other item. In a step with none of these the settings are last:
    a new item at a new station comes back without its station (the station
    rule seats it), a station without its item does not.
  - Each write is issued now and names the writes of this step it waits for
    (`after`), so no write waits for one issued later. The phone runs a tour's
    writes in one queue and needs no `after`.
- **Known limit: a step is not one write.** Each object and the settings are
  separate files, written one after the other. A tab closed between them
  leaves the step half done, and the next open offers what landed. Per
  object, its text and its place are each the one before the step or the one
  after it, and never older; an item that moved into or out of a story comes
  back once, at one of the two. This holds while the browser takes the writes
  and the draft is not moving to another file; the two limits below say what
  a refusal and such a move can cost. What can come back mixed,
  pinned as expected failures at the end of `draft-shared-behaviour.test.ts`:
  - a station's move (both pages): an object can come back where it stood
    while its station moved;
  - an undo of a Restore (the desktop editor): an object can come back with
    the text from after the undo at the place from before it;
  - later work on a note whose station's move was half undone that way (both
    pages): when the note's text goes back to the file's, its record equals
    the file's entry, and the draft takes such a record for no change. The
    next open then puts the note at its moved station, not where the creator
    last saw it. For a note without an edit the same rule is what brings the
    state before the undo back whole.
  - a redo of a Restore (not pinned): a station it brings back has its
    settings written last, so its items can come back seated by the station
    rule.

- **Known limit: a refused write.** The page says that no backup is kept, and
  the other writes of the step land all the same. A refused settings write is
  written again by the next change of any kind (`settingsUnsaved`), which
  closes the gap. When the tab closes before that, or that write is refused
  too:
  - an item moved into a story comes back in neither place. Not one that a
    save wrote free meanwhile: its tombstone needs the settings (`followSave`);
  - an item moved out of a story comes back in the story, and with the text it
    had there even if it was edited since: nothing on the disk says which copy
    is newer.

  A refused write of the item's own record, on its way out of a story, leaves
  it in neither place: the settings land without it. Only a later change of
  that same item writes its record again, no change of anything else does.

- **Known limit: a step while the draft moves to another file** (the desktop
  editor, `editor/editor-draft.ts`). A record or settings that name a file the
  new file does not list wait until its copy has landed, and so does every
  write that waits for them: a new picture's record, or the story of an offer
  that was put off. A tab closed before that leaves, in the draft of the new
  file (the old file's draft keeps the rest):
  - a new picture, and a story that shows such a file, not there;
  - an item moved out of a story and edited in the story again, with its old
    text;
  - an item moved into a story where it was before;
  - an item that came back with its station (an undo) without what the undo
    gave back, its text too;
  - an item deleted just before the move is back in the tour.
- **Each file's objects are read once** (`objectsIn`, a `WeakMap` by manifest):
  a written manifest is never changed, and reading all of them at each step
  made a step slower with every download.
- **Every file a reload may open counts** (`filesToOpen` of
  `tour-document.ts`): the opened one, which a download leaves on disk, and each
  file written since, the last at the end; once a write in place arrived, the
  last alone for the items. Until a save arrives the draft must give the page's
  tour over the opened file, and from then on over the saved one:
  - a landed save is followed (`followSave`), since a step made while it built
    was measured without its file. An item, a story or a station deleted
    meanwhile, or an item taken out of a story or put back, would otherwise come
    back as the file has it;
  - an object back as the last file has it keeps its record while another file
    has it otherwise (an undo after a save);
  - an item that an undo of its station's move carries along has its record
    judged again, though a save took its entry off the list.
- **Known limit: the moment of the landing.** What a landing changes in the
  draft takes a few file writes. A tab closed inside them restores the page's
  tour over the file from before. Over the new one, had the browser it by then, a step
  made while it built can be missing. The page issues these writes before it hands
  the file over, but does not wait for them.
- Fire and forget: the draft queues per id and says its own failures once.
- A landed save is no edit (`isDocumentEdit`): it takes entries off the pending
  list, which `followDocument` would read as forgotten records. A page hands it
  to `followSave`, which leaves those records alone.

## Examples

```ts
const stop = store.listenToDocument({
  predicate: isDocumentEdit,
  effect: (_action, api) => {
    followDocument(
      draft,
      selectTourDocument(api.getOriginalState()),
      selectTourDocument(api.getState()),
      (id) => pictures.get(id),
    );
  },
});
```

## Tests

- `tour-document-draft.test.ts` - an edit (and the same content again), a
  written object's tombstone and a new one's forgotten record, an undo of
  an edited object's delete (record before tombstone), an undo across a
  save that wrote the delete (its tombstone forgotten after the record),
  a redo of that delete (its tombstone written again), a new object's
  undo (no tombstone), a photo's picture, the order of an item's writes and
  the settings for each kind of step that has one, a note back as the file has
  it losing record and tombstone,
  the settings record with and without details, the station poses once a
  station moved, the record written again by an edit that
  leaves it unchanged while `settingsUnsaved` says its last write did not
  land (and not when it landed or the draft has no such method), nothing
  for a save landing
  or across an open; the created stations' frames written by a placement
  that starts one (none for one that joins), read back as they were, and
  a record whose frames do not read keeping the rest, and one broken frame
  among good ones costing only itself; a frame naming a broken sibling
  (a stored `next`, a quiz route) kept and read without the name; the
  codes record written when a code's
  text or the hand changes, not for the same codes, and never for a
  draft without `saveCodes`.
- `draft-shared-behaviour.test.ts` - what a tab closed after any write of a
  step leaves, on both pages: twelve kinds of step on an item, all but one with the
  settings, an item left twice and then deleted from the story, a refused
  settings write, and random steps with crashes. For the desktop editor also
  the same steps while a save builds, while the draft moves to the saved file,
  and in an offer that was put off, with a small and a large item: nothing
  lost, and the newest text there before the large file is copied. The rows of
  the limit of that move are pinned as expected failures.
- `draft-while-saving.property.test.ts` - both pages, the desktop saving by
  download and in place: steps of 21 kinds before, while and after one or two
  saves, the tab closed after every step, and before every write of a landed save.
  Whichever of the page's files is opened next, a Restore gives the tour the page
  showed last, and nothing is offered when that file has it already. Named
  sequences that were lost once, random ones, and a full disk while a save
  lands, also with an item moved into a story while that save was built (seen
  red: in neither place). Pins, and
  a model and a picture of files the tour lists and nothing used (each saved file
  holds what it lists); no narration or character.
- `tour-document-draft-reads.test.ts` - after five downloads, eight steps read
  each file once (seen red: at each step again).
- `tour-document-stations-draft.test.ts` - the stations through the
  record and a restore: renamed, added, deleted,
  reordered, an item copied; only the edited frames recorded, an order
  only when needed, a recorded frame restored at the document's pose, an
  emptied automatic station a save dropped not recorded as deleted; a copied station's own photo as its card
  image (seen red with the image re-attach off); a frame with an image
  step read against the opened tour's assets and lost without them; a
  deleted station an object still names kept; an item moved out of the file's
  story whose station was then deleted; a record of the earlier
  format restoring its poses.
- `tour-document-draft.property.test.ts` - over random broken frames,
  some naming a sibling as `next`: exactly the readable frames come
  back, in order, none carrying a `next`.
- `tour-document-draft-frames.property.test.ts` - a rename and a copy of a
  station a declared character speaks in come back through a restore; a
  frame naming a character the tour lacks costs only itself; every field
  of a station, of each kind of block, step and answer survives the
  record. Its generators are typed field by field, so a field added to
  the format and not generated there fails `typecheck:tests`.
- `creator-draft-follow.test.ts` - the phone reads the stored frames
  against the opened tour: a later write keeps a frame naming its asset.
- `tour-document.property.test.ts` - any sequence of edits written to the
  records and restored over the opened tour gives back the same write.
- The record's reading and comparing, through both drafts:
  `editor/editor-draft.test.ts` and `creator-setup.test.ts` "the draft
  keeps a moved station's pose".
- Through the editor: `editor/editor-session.test.ts` (among them delete,
  download, undo, redo, then a reload that offers the delete again) and the
  parity contract `tour-document-parity.test.ts` (the draft records
  compared).

## Narration in a draft

`draftableObject(object, state, holdsFile?)` (the object, another version of it, or null: not drafted, the draft keeps what it had for the id): a record naming what the draft does not hold - a file neither in the written tour nor among the files brought in (any kind's, by the kinds list's required refs, `objectAssetsHeld`; a captured photo's own picture comes with its record), or a read-along text set here and written nowhere yet. A long text is then drafted with the narration the written file gives it, or none; any other kind with each field naming such a file put back as the written file has it and every other edit kept (`withWrittenAssets`: a size or a move is not lost with the file; a string field names a file by id, an inline asset such as a picture's `imageAsset` by its `id`, so `image` and `imageAsset` are put back together and keep `imageAsset.id === image`; only top-level fields are read, so a kind gaining a nested reference must extend `namedFile`, or the record keeps naming the file and is not drafted), the written record whole when the field cannot be put back, or - written nowhere - not at all. A voice brought in is drafted: its bytes are kept by the draft (`editor-draft.ts`) before the record naming it. A reload offering a narration naming a file the tour lacks would fail every save. A voice whose write did not land (`holdsFile` false, a full disk) counts as not held, so the record keeps the written narration and the text edits. `withFiledNarration(object, file)`: the narration a file gives a long text in place of its own (none when it gives none). `offerableObject(object, file, held)`: a draft's record as an open can offer it when only the files `held` are there: itself, a long text without the voice nothing holds (`withFiledNarration`), or null for one that is left out. Both pages' opens use it and say that a part was left out.

## Characters in a draft

`TourSettingsRecord.characters` carries the declared characters once one
was declared or removed (`charactersRecorded`); `parseSettingsRecord` reads
it leniently through `parseRecordedCharacters`, leaving out an entry that
does not read. Tests: `declared-characters.test.ts`.
