# editor/editor-session.ts

## Purpose

The desktop editor's open tour and its edits: the phone's object
rules (`object-edits.ts`) over the opened tour, and a Save built by the
phone's own Finish rules (`finish-rebuild.ts`). Page-free: the page draws
`model()`, calls the edits and downloads what `save()` returns.

**The tour itself is not here** (D29-D31, root rule "App state lives in the
Redux store"): the open tour, its edits, the history and the save status
are the store's `tourDocument` slice (`../tour-document.ts`), to be shared with
the phone's creator. The session is the page's facade
over it: it asks the document's own guards first (`objectFits`,
`canPlace`, `canStep` - the reducers keep the same rules, so a refusal
here is only the page's words for one) and checks what only the page can
(a photo's picture for an undo), then dispatches. An edit's payload is
shaped by the document too (`pinTextChange`), and the
save is the document's (`../tour-document-save.ts`): thunks dispatched
into the store, whose handle keeps the newest bytes, the photo spots'
decision and the save queue, while the slice's save status says whether
a save runs, landed or failed. The session imports none of the shared
rules itself (`config/.dependency-cruiser.cjs`). Its closure keeps
imperative resources only - that handle and the one files table, every
file's bytes by asset id: a photo's picture, a file brought in (Blobs are
never state).

## Public API

- `createEditorSession({ session, manifest, levels, fileName?, draft?, loadPhoto?, store? }): EditorSession`
  (`manifest` as `openTourForEditing` opened it; the document drops a
  file's debug camera captures)
  - `store` - the page's store, built with the editor's page slices
    `EDITOR_SESSION_SLICES` (`{ assetShelf }`, exported here so the page
    and the tests mount the same set; `EditorSessionStore` is its type);
    a fresh one when absent (tests). Creating the session dispatches `opened` (with a
    fresh `newTourId()` for a tour without an id, Q-I): whatever
    the store's document held is gone, and an older session on the same
    store is disowned (`generation`) - its edits are refused with
    `NOT_IN_TOUR`, a save it started before lands nowhere, a save or a
    move of the walk asked of it after refuses ("Another tour was
    opened since"), and everything it reads (`model`, the counts, the
    details) is its own tour as it stood when replaced - never the new
    one's. "As it stood" follows the store
    (a listener on `listenToDocument` keeps the newest state of this open
    after every action that changed the document), so an edit or a landed
    save that no read followed is part of it. This relies on Redux
    Toolkit's listener middleware calling the effect synchronously after
    the reducer, inside the dispatch (its `notifyListener` calls the
    effect before its first await): a read right after a dispatch never
    finds `last` behind.
  - `draft` - the `EditorSessionDraft` every edit, move,
    delete, undo and redo is backed up through (`editor-draft.ts`): the
    four `DraftObjectWrites`, whose delete sequence is `draft-actions.ts`'s
    as the phone runs it, plus `saveSettings` for the tour-level settings
    and the optional `settingsUnsaved` (a refused settings write is
    written again at the next edit). The draft follows the document's
    STATE, not the gesture: a listener on the store's `listenToDocument`
    runs `followDocument` (`../tour-document-draft.ts`) after each edit, undo,
    redo or restore - per id whose standing against the saved file
    changed, the record, its tombstone, or their removal, and the settings
    record when it changed - and `followSave` after a save that landed, before
    the page tells the draft of the file (`built`, `landed`, `moved`).
  - `loadPhoto` (W2) - reads a placed photo's picture by its image name
    (default: the opened zip's `loadContentEntry`); the page passes the
    copy last written, since a save replaces the file. When it fails, the
    picture is read from the session's own last saved bytes
    (`zip-blob.ts`; right after an in-place write the page's copy may not
    read yet). A save waits for the pictures being read.
  - `model()` - the `EditorModel` of the tour with the edits applied.
  - `moveChild(id, to)` refuses in words; an `unsaved` refusal names the
    item's kind ("Save the tour first: an audio added here can go into a
    story once the tour's file holds it."), read from the tour as the next
    write carries it (a free item placed here is an object record).
  - `changeCount()` - edits and deletions not yet in a saved file, by
    content (a text edited back is no change), plus one while the "needs no
    GPS" setting differs from the saved file, plus one per detail that
    differs from it (W2); `pendingIds()` - the notes
    with an edit or a move not yet saved; `savedName()` - the name every
    save of this open is written under (`finishedFileName`), which the page
    names the walk's file after before a save ran (the page does not import the
    Finish's rules).
  - `needsNoGps()` / `setNeedsNoGps(on)` -
    the tour's "needs no GPS" setting as it stands with the edits, and its
    edit: `changed` (backed up through `draft.saveSettings`) or
    `unchanged` (the same value: nothing written). A save writes it into
    the manifest it builds (`needsNoGps: true`, which the framework's
    writer puts at minor 2) or leaves the field out (false is never
    written). The phone's Finish keeps the flag the same way: the rebuild
    spreads the opened manifest (`finish-rebuild.ts`).
  - `details()` / `setDetails(form, needsNoGps?)` / `coverChoices()` - the
    tour's name, description, cover and
    contact as a `DetailsForm` (`../tour-details-form.ts`), with the edits;
    their edit, all at once: checked by `checkDetailsForm` through the
    document's `detailsChange` (shared with the phone's rename)
    (`../tour-details-form.ts`: the format's rules, `tour-details.ts` in
    the framework; the name by `checkTourTitle`, trimmed, at most
    `TOUR_TITLE_MAX_CHARS` = 80 characters counted as code points -
    a name kept as it stands passes whatever its length, so a tour named
    longer elsewhere can still have its other details edited),
    refused in plain words for what the format would drop (never its field
    names in quotes), `unchanged` for the same values, else `changed` and
    backed up through `draft.saveSettings` with the whole record. An
    emptied field REMOVES the detail. The cover choices are the tour's
    images as they stand (its placed photos and image assets,
    `tourImageIds`) with their zip entry (`tourCoverEntry`); a recorded
    walk photo has no id and is no choice.
  - `coverChoices()` reads the assets as they stand (`manifestNow`, files
    brought in this session too), the same ones `coverImageIds` admits, so
    the picker always lists, and checks, the cover `details()` shows.
  - `noGpsCheck()` - `no-gps-check.ts`'s `checkNoGps` over the open
    tour's stations and codes: what the setting's warnings are about (the
    stations farther than 40 m from every code that can place the tour,
    and whether a code can place it).
  - `editText(id, text)` - `pinTextEdit`'s outcome, through the document's
    `pinTextChange` (`edited`, `unchanged`, `refused` with the phone's
    sentence; `refused` with `NOT_IN_TOUR` for an id the tour no longer
    carries).
  - `editBlockView(id, view)` - a free block's view, one undo step named
    "the view of <name>" through the document's `edited`; `unchanged` for
    its own view; refused in words (`NOT_ITS_VIEW`) for a view its kind may
    not stand free in (`TOUR_FREE_BLOCK_VIEWS`: the format would refuse a text's
    or a picture's card at save), `MODEL_VIEW_ELSEWHERE` for a model (its view is
    `editModel`'s), `NOT_IN_TOUR` for an id the tour no longer carries.
  - `editPictureTag(id, shown)` - a picture's tag, one undo step named
    "the tag of <name>"; shown removes `showTag` (absent is shown), hidden
    writes `false`; `unchanged` for its own state; refused for a block that
    is no picture (`ONLY_A_PICTURE_TAG`) and an id the tour lacks.
  - `editPictureViewpoint(id, viewpoint | null)` - a picture's or a
    video's viewpoint, one undo step named "the viewpoint of <name>"; null
    stands a fresh one in front of the block (`picture-viewpoint.ts`'s
    `mintViewpoint`, from its pose in the station's frame); `unchanged`
    for the one it holds; refused for a block that is neither
    (`ONLY_A_PICTURE_VIEWPOINT`, "Only a picture or a video has a
    viewpoint."), a
    viewpoint the format would refuse (`NOT_A_VIEWPOINT`: a place past
    `TOUR_ITEM_MAX_OFFSET_M` on any axis among them; its words state
    that bound, the lens and the depth from the format's constants) and an id the
    tour lacks. `editBlockView` switching a picture without a viewpoint
    into a viewpoint view mints one in the same step, so a creator never
    holds a viewpoint view that draws as a plain plane; switching away
    keeps the viewpoint for a switch back. A video switched to stand-here
    gets its first the same way (`tourSeenFromViewpoint` decides both);
    a window gets none.
  - `editBlockField(id, field, value)` - `blockFieldEdit`'s outcome
    (`block-fields.ts`: a short text's description, a picture's
    title, caption or alt text, a model's title), one step through the
    document's `edited` named "the <label> of <name>"; `refused` in
    words over the format's cap, `NOT_IN_TOUR` for an id the tour no
    longer carries. An id that is a block a station's story shows
    (`storyBlockFields`: a short text's caption too, no declared
    character's name) is checked by the same `blockFieldEdit` for its
    words, then written as that station's edit (`storyText`, one step
    through `stationEdited`); the document's own refusal (`storyText`)
    has a sentence of its own. A free short text's `caption` is its pin
    text: it goes `editText`'s way (`pinTextEdit`'s rule, "the text of
    <name>"), so a pin's caption has one rule, never two.
  - `remove(id)` - `deleteObject`; `{ kind: "deleted" }`, undone like any
    edit (`undo()`). A deleted photo's picture is kept for that undo - the
    one its entry carries, else read once through `loadPhoto` - since a
    save that writes the delete leaves it out of the file. For an id the
    tour no longer carries it changes nothing and returns the same
    `EditorRefusal` as `editText` and `move`, so the page shows no
    "Deleted" toast and no Undo. The undo of a delete of an
    edited note writes the record to the draft again.
  - `place(object)` - a new object (`placed`): refused for an id the
    tour carries and for a spot further from its station than a tour can
    carry. The desktop has no placing gesture yet; the parity contract
    drives it, as the phone places in AR.
  - `moveStation(stationId, geo)` - D17 (`stationMoved`): the frame moves
    and every object of the station moves rigidly with it, each an edit at
    its new spot (its local pose kept), as the phone's settle leaves its
    lists. Refused for a station the tour does not carry, and (in the same
    words as an object's move, "That spot is not on the map.") for a pose
    that is no spot: a latitude, longitude or height that is not finite,
    a latitude or longitude out of range, or a heading or rotation that is
    not finite. The 3D view's drag of a station's middle reaches it.
  - The 3D editor's station and item edits (desktop only; the phone edits
    stations by placing in AR). Each is ONE step through the document's
    actions (`../tour-document.ts.md`), backed up through the draft like
    any edit, and refused in plain words, changing nothing, for what the
    document's guards refuse (the station field the format refuses,
    `stationEditChange`; `NOT_IN_TOUR` for an id the tour no longer
    carries; `NOT_APPLIED` when the tour changed under the call):
    - `editStation(stationId, edit)` - title, found radius (2 m to 300 m),
      description, card image, a story character's view, advance and
      facing (`StationEdit`): `edited` or `unchanged`.
      `unchanged` also when the document dropped the edit (its revision
      did not move): an edit of a station a delete emptied that leaves it
      with nothing of its own (its radius alone) is not listed, so no step
      was taken. Known case, left for the inspector's editing: a
      title cleared on such a station, while it is selected, takes it off
      the list under the selection - the edit is right (a reload agrees),
      but the inspector loses what it showed.
    - `addStation({ lat, lon, alt })` - an empty automatic station there,
      `Station N` by its place: `added` with its new id; `NOT_ON_MAP` for
      a point nobody can draw.
    - `deleteStation(stationId)` - the station with its items; the tour's
      last station is refused (`LAST_STATION`).
      Its photos' pictures are kept for the undo, as `remove` keeps one.
    - `reorderStations(order)` - every station once (`NOT_AN_ORDER`
      otherwise): `reordered` or `unchanged`, `held` while the draft
      question waits.
    - `duplicateStation(stationId)` / `duplicateObject(id)` (async) - a
      copy beside the original (a station twice its found radius plus 5 m
      east, an item 1.5 m east); a photo's picture is read first (the
      page's copy, `loadPhoto`, then the newest zip; `PICTURE_UNREAD` when
      none reads) and held under the copy's id (a note gone, or the tour
      closed, during that read is `NOT_IN_TOUR`), so the save writes the
      copy's own `content/<id>.<ext>` and the draft keeps it. A station's
      copy mints a new id for every block of it, its story's too (block
      ids are unique across the tour). Held by the draft gate either
      returns `{ kind: "held", landed }` as `duplicateFolder` does,
      `landed` giving the `duplicated` result once the copy is in the
      tour, null (its held pictures dropped) otherwise.
    - `addStory(stationId)` (named "New story", or "New story n" with the
      least n from 2 while that name is taken, so a delete never makes a
      name repeat), `renameStory(id, title)`, `duplicateStory(id)` (mints a
      new id for the story and each child; `{ kind: "held", landed }`
      while the draft question waits, `landed` giving the `duplicated`
      result once the copy is in the tour, null otherwise; a picture block shares its
      image file with the original on purpose, as a station's copy does:
      the bytes are the same, and a save keeps every file any block still
      names, so deleting either one never takes the other's picture;
      `editor-session-files.test.ts` pins it), `deleteStory(id)` (says how
      many children went and `stationGone` when its untitled automatic
      station, kept by nothing else, went with it),
      `addToStory(storyId, kind, at?)` (a kind made from words),
      `addEntryToStory(storyId, child, at?)` (an entry made elsewhere - a
      file's, `new-file-item.ts` - added at the story's end, or before its
      child at `at`, 0-based, as the cards' "Insert step" asks, refused for a story that is gone or an id
      the tour holds), `deleteStoryChild(id)` (says how many
      answers no longer lead anywhere), `addStepToStory(storyId, kind, at?)`
      (a new choice or quiz, `newStoryStep`, at the story's end or at
      `at`),
      `setStoryStep(step)` (a choice or quiz rewritten whole by its
      inspector; refused in words when the format would refuse it - a jump
      to a gone step, a blank text, points below 0),
      `setStoryAdvance(id, advance)` - the
      tree's and the inspector's story edits, each one step, a refusal said
      in the creator's words.
    - `moveChild(id, to)` - a station's item or story moved within its
      station, or onto another (`{ place: "station", station }`, standing
      at its centre) (`ChildMoveTo` of `station-children-moves.ts`; the tree's
      drag and the inspector's Earlier, Later and Move buttons), one step
      (`childMoved`): `{ kind: "moved", answers, floored }` (how many
      answers that led to it now go on to the next entry, and whether it
      took its kind's world view), `{ kind: "unchanged" }`, or a refusal
      in words (a choice or a quiz leaving its story, a story into a story,
      a model without a size standing free, a picture made here before the
      tour holds its file); a video leaving its story stands free as a
      screen (`floored`).
    - `groundItems([{ id, alt }])` - "Put on the ground": the altitudes the
      page measured, ONE step for all; refused whole for an unknown id or
      a height beyond an item's reach of its station (`HEIGHT_REFUSED`).
      `unchanged` when each stands there already and in no ground.
      `byHand` on an item: a typed height, which keeps its depth.
    - `setExtent(id, value)` - a block's size, the field its placement
      row's `size` extent names (`../placement/placement-rows.ts`): a
      placed model's `sizeM`, 0.05 m to 500 m, a picture's `widthM`,
      0.05 m to 50 m; refused out of the row's bounds ("Its size must be
      from ..."), and for a block whose row has no size.
    - `moveFolder(folderId, geo)` - a plain folder's origin at a whole
      pose (the gizmo's drag of a folder chosen in the tree, its typed
      place): written as its pose in its holder (`folderMoved`), its
      items following rigidly; "unchanged" for the pose it has; refused
      for a folder the tour lacks (`NO_SUCH_FOLDER`), a spot on no map,
      and a move the document refuses (an item beyond its station's
      reach, `FOLDER_TOO_FAR`).
    - `deleteFolder(folderId)` - a plain folder deleted with everything
      in it (`folderDeleted`), one step: `{ kind: "deleted", items }`
      (how many items went); each photo's picture is kept for the undo,
      as `remove` keeps it. Refused for a folder the tour lacks.
    - `duplicateFolder(folderId)` (async) - a plain folder copied beside
      itself with everything in it (`folderDuplicated`), one step:
      `{ kind: "duplicated", folderId }` (the copy's). Every folder and
      item in it gets a new id (`newObjectId`); each photo's picture is
      read first and held under its copy's id, so the save writes it.
      The new ids are minted from the tour as it stands after that read.
      Refused for a folder the tour lacks, a picture that cannot be read,
      a folder whose items changed during the read (`NOT_APPLIED`: a
      photo added meanwhile has no picture read), and a copy taking an
      item beyond its station's reach (`FOLDER_TOO_FAR`); the held
      pictures are dropped then. Its step, like `deleteFolder`'s, names
      the folder in quotes (`the copy of "Shots"`).
    - `pasteStations({ afterStationId, stations })` (async) - copies of
      the stations, each after the one before (the first after
      `afterStationId`) and beside it, `stationsPasted` as one step named
      `the paste of <name>` or `the paste of <n> stations`; pictures read
      first as for `duplicateStation`, which runs through the same
      `copyStations`; `{ kind: "pasted", stations }`, refused for a station the tour lacks. The
      stations' items are read again after the picture read: a tour
      closed meanwhile is `NOT_IN_TOUR`, a station gone or its items
      changed (by id or order) is refused, so a note deleted meanwhile
      never comes back as a copy.
    - `pasteStories({ toStationId, afterStory, stories })` - copies of the
      stories into the station, in order after `afterStory` (null: after
      its last story), every child under a new id, `storiesPasted` as one
      step; `{ kind: "pasted", stories }` or refused for a story the tour
      lacks (`NO_SUCH_STORY`); `held` while the draft question waits,
      landing as `pasted` once every copy is in the tour, else null.
    - `moveChildren(moves)` - a Paste of a cut: each move checked with
      `childMoveChange` as `moveChild` checks one (its refusals in the
      same words), then `childrenMoved`, one step named
      `the move of "<name>"` or `the move of <n> items`; `{ kind:
"moved", answers, floored }` summed over the moves; `held` while the
      draft question waits, landing as `moved` once every item stands in
      its target station, else null. `reorderStations` is held the same
      way, landing as `reordered` once the stations stand in that order.
    - `paste(plan)` (async) - the clipboard's notes and plain folders
      copied into the station `plan.toStationId` (`clipboardPasted`), one
      step for the lot: `{ kind: "pasted", objects, folders }` (the
      copies' ids, in the plan's order). Each copy keeps its pose within
      its station, so it lands where its source sat in its own, moved
      `plan.shiftM` east for a repeated paste (`clipboard.ts`); every
      copied folder and item gets a new id; each photo's picture is read
      first and held under its copy's id, as `duplicateFolder` does, and
      the step re-checks after that read that every source and the
      target station are still there (`NOT_APPLIED` otherwise). Refused
      for an id or a target station the tour lacks, a picture that cannot
      be read, and a copy the document refuses (`FOLDER_TOO_FAR` when
      folders are pasted, else `TOO_FAR_FROM_STATION`: past the reach;
      the scale rules `clipboard.ts` says first, and a refusal caused by
      a folder resized during the read is said by `clipboard.ts`'s
      `pasteScaleRefusal`, as the resize it is); the held pictures are
      dropped then. Held by the draft gate it returns
      `{ kind: "held", landed }` as `duplicateFolder` does, `landed`
      giving the `pasted` result once every copy is in the tour. Its
      step is `the copy of "<name>"` for one folder, `the copy of` and
      the note's name for one note, else `the paste of <n> copies`.
    - `scaleFolder(folderId, value)` - a plain folder's scale, 0.1 to 10
      times (`folderScaled`): its whole group grows about its origin;
      "unchanged" for the scale it has (none counts as 1); refused out of
      the bounds ("Its scale must be from 0.1 to 10 times."), for a
      folder the tour lacks, and like `moveFolder` for an item taken too
      far.
    - `pose(id, geo, { newStation?, joinStation? })` - an item at a whole
      pose (position, height, turn), keeping its station or changing to
      `joinStation`, refused like `move`; `newStation` ("Move to a new
      station") starts one where it stands.
    - `moveToNewStation(id)` - "Move to a new station" where the item
      stands, turned as it is, the new station right after the one it
      left (`afterHome`): one step, `{ kind: "moved", stationId }`
      naming the station it made; refused for an id the tour lacks,
      and for an item in a folder (`folderRefusalLine("staysInStation")`,
      the tree's rule: a folder's item stays in its station).
  - `undo()` / `redo()` - one
    step of the edit stack: `{ kind: "undone" | "redone", what }` (`what`
    names the step: `the text of "<label>"`, `the move of …`, `the delete
of …`, `the "needs no GPS" setting`, `the tour details`, `the restored
changes`; a label is cut at 40 characters (`truncated`, split-safe), a label-less object is named
    by its kind, "a photo", "a 3D model"), `{ kind: "nothing" }` at either end, or `refused`
    in words: while a save runs (`SAVE_RUNNING`), and for a photo whose
    delete a save wrote and whose picture could not be read
    (`PICTURE_GONE`; the step stays). Every edit kind is one step - a
    text, a move, a delete, the setting, the details (all at once), a
    restore (all of it); a new edit drops what could be redone; at most
    200 steps are kept (`TOUR_HISTORY_LIMIT`). The history is the
    document's, over all of it - the station frames included - so an undo
    after a save that dropped an emptied station brings it back WHERE IT
    STOOD in the order.
  - `revision()` (W2) - counts every edit, undo and redo: the page's
    delete toast runs its Undo only while its delete is still the newest
    step.
  - `pictureOf(id)` (W2) - the kept picture of a photo brought back by an
    undo after a save; the card draws it, since the file no longer carries
    it.
  - `restore({ objects, deleted, settings? })` (the record's part built
    by `../settings-record-offer.ts`'s `restoreWithSettings`, the phone's
    rule too) - a draft's work put back by the session's own rules: an
    object the tour carries takes the draft's version (`upsertPlaced`), a
    deletion its tombstone (`deleteObject`); the whole draft comes back
    (no edit is taken while the offer is undecided, `draft-edit-gate.ts`,
    so none is outranked here); an id the tour no longer
    carries is skipped; an object its station cannot carry (a draft
    of an older build, or whose station is gone) is seated by the
    rule, never skipped; the stations the draft's objects were seated in
    that the tour lacks come back whole first (the record's
    `createdStations`, with `handMadeStations` naming those added by
    hand);
    the settings are applied (counted among `changed`), and the
    record's details likewise (each changed field counted;
    a cover naming no image of the tour - a photo deleted since - is
    dropped and the rest restored; other details the format
    would drop leave them as they are); the record's station poses that
    differ from the tour's (`changedStations`; each such station counted; applied
    before the objects, so an item restores under the frame it was placed
    under, and its reach is checked there); the stations edited there (the
    record's `frames`, at the
    opened file's poses, `order` and `deletedStations`: a station renamed,
    added, deleted, reordered or copied there; the stations it does not
    name keep the opened file's version; each station change counted,
    `stationEditsBetween`); a copy made there (the offer's
    `made`, an id the tour does not carry) put back with its picture
    (`files`; a photo copy without one is skipped); what was applied
    is written to the draft again, in one go once all of it came
    through, and a record of an item that came back in a story is forgotten
    (`forgetStoryCopies`). The picture of each photo it deletes is kept for an undo, as
    for a delete made here.
    Returns the counts. **After a throw** (`restoringFrom` stays
    set) this session writes nothing more: the draft keeps every record it
    had, and `save`, `saveCopy`, `moveWalkOut` and what waits in their queue
    are refused where the snapshot is taken (`RESTORE_BROKE_OFF`). A save
    whose snapshot was taken before holds the tour without the draft and
    finishes. The page is then only reloaded (`draft-offer.ts`).
  - `save({ keepScan, inPlace? })` - the document's save thunk
    (`../tour-document-save.ts` `save`, through `dispatchThunk`):
    `rebuildFinishedTour` with `levels: []`, from the last
    save's bytes; returns `{ blob, filename, scanLeftOut, written }` (`written`: the manifest the zip carries, for the draft's
    bases) and advances to what was written (`saved`,
    `pendingAfterRebuild`). `inPlace`: the page writes it over the opened
    file, and the document learns where in its history that file stands
    (`saved`'s `inPlaceAt`): an undo or a redo across it is then due a
    resave (D33, `../tour-document.ts.md`).
  - `saveCopy({ keepScan })` - File's "Save a copy…": the same rebuild as
    `save` (queued behind a running save, the pictures read first), from
    the same snapshot, named by `copyFileName`; it never lands - the
    document, its change count, its history and where its file stands are
    as they were, so the next `save` still writes the tour's own file.
    Refused like `save` once another tour replaced the session.
  - `debugData()` - the debug data of the OPENED file
    (`session.readWholeArchive()` under the session's budget) as a debug
    bundle (`buildDebugBundle`, the same identity as the move's), queued
    with the saves; refused in words for a file without a walk. For "Save
    the debug data" after a save that left the walk out: the newest bytes then
    carry none.
    Changes nothing of the session. For a tour opened from a file the
    "opened bytes" are a reference to that file (a `File`), read when
    this runs: valid only while the file on disk is unchanged - a copy put
    in its place first makes the read fail, which the caller shows.
  - `debugTour()` - the tour an added debug data file is compared with
    (`bundleMatchesTour`, "Add debug data…"): a listed tour's series, the
    tour id the OPENED file carries (never the one its open minted, which
    is in no file until a save writes it: comparing by it would call this
    session's own bundle another tour's once the original, still without
    an id, is opened again), the title of the newest written file (an
    edit not yet saved is not the file's), the saved file name. A bundle
    this session saves names the tour id of the newest written file
    (`debugData`, the move), the copy it was saved beside.
  - `walkEntries()` - the walk recording's entries in the newest bytes
    (the last save's, else the opened file's; `scanEntryNames`): none once
    it was moved out, or when a save left it out.
  - `moveWalkOut()` - "Move the debug data out" (W2, D19), queued with
    the saves: a `WalkMove` with the debug bundle (`buildDebugBundle` of
    `../debug-bundle.ts`: the whole
    recording of the newest bytes, every frame included, so it is a
    complete recording on its own - byte for byte, under its own paths,
    plus `debug-bundle.json` and the note naming the tour's file, its
    title and, for a listed tour, its series;
    named by `debugBundleFileName`, `castle.zip` -> `castle-debug.zip`;
    it replaced the walk's own zip, `castle-walk.zip` with
    `about-this-walk.txt`) and the tour
    rebuilt without the walk (`keepScan: false`, with the pending edits
    from the same bytes: the opened file is read once), or a refusal in
    words: `NO_WALK`. Every recorded frame moves with the walk, also one
    a file's capture spots named: a visitor never reads it.
    **Nothing changes until
    `commit()`**: the page writes the walk's zip first, then the tour,
    and commits only when both landed; `current()` says no other save
    landed since the build and no step since uses a file the move's tour left
    out (`leftOut` of `../tour-document-save.ts`; asked before the tour is written, so a stale
    move writes nothing); `commit(inPlace?)` (`inPlace`: the tour was written
    over the opened file, as for `save`) then makes the
    walk-free bytes the newest (the save handle's `land`; the series
    version advances as in any
    save), so no later save - an in-place autosave keeps "the walk" of the
    bytes it rebuilds from - can bring the walk back. It throws when
    another save landed since the move was built (the page holds saves
    while a move runs), or when such a step was made - but not when the tour
    was written over the opened file and no save came before: that file's old
    bytes can no longer be read, so the files the move leaves out are copied
    when it is built, and the ones used since are brought in again (table,
    draft, `assetsAdded`; one already brought in here, a smaller file, keeps
    its own bytes). It answers `{ backedUp }`, a promise: false when the
    draft could not keep one of those files. A moved-out bundle never comes back into the
    tour; the editor only shows it (`edit-main.ts`, "Add debug data...").
- The module-private `WalkMove` and `NO_WALK` are read through `moveWalkOut()`.
- `EditorSession`, `EditorSave`, `EditorSessionDraft`, `TOO_FAR_FROM_STATION`; the module-private `CoverChoice` (an image id and its zip entry) and `UndoOutcome` (`undo()` / `redo()`'s result) are read through the session's methods.

- `copyFileName(name)` - a copy's file name: " copy" before a trailing
  `.zip` (any case), or at the end of a name without one
  ("tour.zip" -> "tour copy.zip").
- `editModel(id, edit)` - one of a model's own edits (`model-edits.ts`:
  its view, a note, a section, its clip), one undo step named for the part
  and the model ("the title of note 2 of The arch"). Refused for an id that
  is no model and for what the format refuses, in
  words. The default view rule applies only to a model placed in this
  session whose view the creator has not touched (`createDefaultViews`): every
  model read from the file, restored from a draft or copied counts as the
  creator's choice, so a reopen never hands a saved view back to the rule
  (the old in-memory set of chosen views let a first note
  override a saved view after a reopen). A `view` edit - the chip already
  pressed included - takes the model out of the rule for good; an undo
  does not put it back.

- `setVideoPoster(id, image)` - brings in the picture (a frame the
  inspector's preview took) as `addFile` does, as an image, then makes it
  the free video `id`'s `poster`, in one step. It is refused in words,
  changing nothing, for an id that is not a free video (a story's video,
  another kind, a removed id) and for a picture `addFile` refuses.
- `setItemFile(id, file, fileName)` - the item `id` (free, or a block a
  station's story shows) made from `file` from now on: brought in as
  `addFile` does for the block's file kind (`../block-file.ts`), then one
  step - a free block through `edited` (a free picture's inline
  `imageAsset` follows), a story block through the station edit
  `storyFile` (a video takes the new minted poster, or none). Refused for a
  gone id, a block made of words, and what `addFile` refuses.
- `setItemAsset(id, assetId)` - the same for a file the tour lists
  already (the shelf's "Use in..."): one step, no read; a video in a story
  takes the poster minted with the file (`posterOf`), or none. Refused for a gone id or file, a block made of
  words, and a file not of the block's kind ("That file is not of the kind
  this item is made from.").
- `posterOf(assetId)` - the poster minted with a video this session
  brought in (the shelf's entry keeps its id); undefined for none.
- `addedFileOf(id)` - the bytes of a file this session brought in (the
  shelf's thumbnails); undefined for an opened tour's file.
- `deletePlan(assetId)` - what deleting the shelf's file would do, in
  plain words (`fileDeleteWords`: "Deletes 2 items, removes it from 1
  other."), or why it cannot be deleted (`fileUseRefusal`): a long text
  shows the picture inside its words (named, "Take it out of the text
  first."), a character of the tour is drawn with it, the shelf no
  longer holds it.
- `deleteFileAndUses(assetId)` - the shelf's delete of a file in use, as
  `deletePlan` says: the items made of it deleted, the ones mentioning it
  (a narration, a poster, a voice, read from the format's references,
  `file-uses.ts`) and a station's card image without it, in one step
  (`fileUsesDeleted`) - an undo like any other, which brings the card
  back with the items (the shelf puts back a card whose file the tour
  names again) - then the shelf entry. A captured photo made of the file
  keeps its picture for an undo after a save. Returns `{ kind:
"deleted", what, words }` or the plan's refusal; where nothing used
  the file any more (a confirm gone stale) no step is made, only the
  card goes, and the outcome carries `undo`, the card's own put-back,
  which the page offers on its toast; after a step the page offers the
  edit stack's Undo.
- `replaceCount(assetId)` - how many items and station cards use the
  file: what "Replace everywhere" switches.
- `replaceFile(assetId, file, fileName)` - "Replace everywhere": `file`
  brought in as `addFile` does for the old file's kind (onto the shelf),
  then every use switched to it in one step (`fileReplaced`). Refused in
  words for a file the shelf no longer holds, one a character of the
  tour is drawn with (a character's pictures stay exactly as drawn), a
  file of another kind, and the same file.
- `addFile` always hands the file to the shelf: a file the tour holds
  already gets its card back when it had left the shelf.
- `addFile` hands the shelf a video's minted poster id and length
  (`ShelfVideoLook`), so its card shows the poster and can warn.
- `assetOf(id)` - a listed file by its id (brought in here, or in the
  written tour); undefined for none.

## Invariants & assumptions

- `find()` never throws: an id the tour no
  longer carries - a card outliving its object - is refused in words.
- **While the draft question is open no edit is taken** (`HELD_SESSION`,
  `HELD_SHELF`, `HELD_IMPORTS`, put in front of the methods with
  `edit-lock.ts`'s `askFirst`): each method that changes the tour, reads a
  file into it or starts a job shows the question and answers a refusal
  (`DRAFT_ANSWER_FIRST`) before it does any work, since `addFile` and
  `swapAsset` write to the draft before they dispatch. Undo and redo are
  held too: a `restore` that threw half way leaves its step in the history.
  Reading,
  saving and `restore` run. A method added to one of the three interfaces does not
  compile before its table names it.
- A restore is one step to undo, the deletions it applied with it.
- **An undo is an edit** (W2): a step is a snapshot of the edits' effect
  (the objects as they stand, the setting, the details), and going back
  to it is measured against the file as saved NOW - so an undo after the
  save that wrote its step is a change of its own, pending until the next
  save writes it. Written to the draft too - but a note an undo brings
  back after a save wrote its delete is offered by a later open only when
  its record carries no `seen` base (`editor-draft.ts.md`), so such an undo
  may last only this tab; the page
  therefore holds autosave while a delete's Undo toast is offered.
- Undo and redo are refused while a save runs: the save's end moves the
  saved file the step is measured against.

- Saves (and moves of the walk) run one after another: one called while
  another runs starts when it ends.
- The edits are snapshotted before the save's first await: an edit made
  while it runs stays for the next save, by content.
- `filename` is `finishedFileName(session)` (the opened file's name, made
  safe); the model's title falls back to `fileName` (the shown name).
- The editor places nothing new yet: every entry is an edit or a move of
  an object the tour carries.
- The setting is snapshotted with the edits: a toggle made while a save
  runs is the next save's; the details likewise.
- **A cover follows its image** (W2): the cover as chosen is kept, but
  shown and written only while its image is in the tour - a deleted photo
  takes the cover with it (no change lingers once that is saved), and an
  undo of the delete brings it back.
- The settings record carries the details only once they were set or
  restored here: a record without them has no opinion about them
  (`editor-draft.ts`).
- `stationLocked` (optional input): `moveStation` refuses a station it names as locked with `STATION_LOCKED`, before anything is dispatched. A station's radius, title, delete and copy are not pose edits and stay open. Undo and redo are outside the lock: they replay steps already made. So is a draft's Restore (`restore`): it puts back station poses the creator made in an earlier visit, locked or not - a replay of their own work, as an undo is. Without the input (the phone, a test) every station moves as before.

## Files over the caps

`fileReaders.limits` (default `TOUR_FILE_LIMITS`) and `fileReaders.shrinks` reach `readTourFile`; the session keeps each added file's name by asset id and hands the save handle `maxFileBytes` (entry cap less margin) and `fileNameOf`, so a save that would write a file still over the cap is refused with words naming it. `shrinks` is derived from the shelf's optimizer table (`optimizerShrinks`, set before `fileReaders` so a test may still override it); every row is null in this build, so today a file over the cap is refused at the drop as before.

## Tests

`editor-session.test.ts` on real zips: an edit, a move and a delete reach
the saved `tour.json`; an empty pin refused; a delete undone in place; an
edit made during a save kept for the next; the saved file's name; the
draft's calls (an edited note's delete undone writes its record again),
a restore (the whole draft, unknown ids skipped), an unknown id refused,
a move far beyond its station seated in a station at its new spot (and
the emptied one dropped) and a draft offering one restored the same way, a
new note NAMING a station too far away refused in words
(`TOO_FAR_FROM_STATION`),
and a saved zip keyed as opening it would (`tourFileKeyOfFile`). The
"needs no GPS" setting: written at minor 2 when on and
left out when off (the raw `tour.json`), a toggle back being no change, a
flagged tour opening on and keeping the flag through another edit's save, a
toggle during a save waiting for the next, its draft writes, a restore
(live change winning), and `noGpsCheck`. The tour details (W2): written
at minor 3, each a change until saved; an emptied field removing the
detail and the same values no change; plain-words refusals changing
nothing; the cover choices (photos only, never a pin); the cover going with
its photo; the whole record backed up once per change; a draft's details
restored unless changed here; a draft naming a deleted cover restoring
the rest; a long stored name not blocking other edits; the walk-through
with the real draft (cover chosen, saved, its photo deleted, saved,
reopened: no offer); a deleted photo's picture read from
the session's last bytes when the page's copy does not read. Moving
the walk out (W2, D19): the walk's zip carrying the whole recording byte
for byte (the frame a file's capture spots named too) and the note, and the tour none of the
walk, also after the next save with `keepScan`; nothing changed before
`commit()`; `commit()` refused once another save landed; every frame
the walk's (also one a file's capture spots named, which the document
drops); a tour whose file carries no capture spots moved out the same,
and one without a walk refused; the note naming a listed tour's file,
name and series; the opened file read once; a walk none of whose frames
the tour carries (the real sample recording without its photos) moved
out, and left out by a lean save; the walk's file name. Undo and redo (W2): every edit kind undone
newest first and redone; a new edit dropping the redo; the revision; an
undo after a save being a change the next save writes; a saved photo
delete coming back with its picture, and refused in words (the step kept)
when the picture could not be read; refused while a save runs; every step
backed up in the draft; a cover coming back with its photo; a deleted
placed model coming back across a save with its model file (the history
keeps the asset); a restore as one step; an undo after a save that dropped the emptied station putting the
note back into that station (`tour-content.ts`).
`editor-session-stations.test.ts` on real zips: each station edit one
undo step, and each refusal in words changing nothing; an edit the document
drops (the radius of a station a delete emptied) "unchanged"; the last station
refused, another deleted as one step; a copied photo station saving the
copy's picture under its own content file; an item moved into a station
of its own and items put on the ground as one step; a folder moved and
scaled with its items, each one step, and its refusals in words changing
nothing; renamed, added,
copied, deleted and reordered stations coming back from the real draft
after a reload as the save had them.
The tour document (D29-D31): a later open on the same store disowning the
session (its edits refused, a save begun before landing nowhere, one asked
for after refused, its reads its own tour), and a replaced session reading
its tour as it stood when replaced, an edit no read followed included. The
save thunk itself: `../tour-document-save.test.ts`. Save a copy: the
copy carrying the edits under "<name> copy.zip" while the change count,
the undo and the next save are as before; `copyFileName`'s cases; a
copy asked for during a save waiting for it.

`station-lock.property.test.ts` drives a real session with random command sequences (moves, radius, rename, delete, copy, reorder, item moves and poses, grounding, adds, and the lock itself; up to 30 at full length) and checks that no command changes a station's pose while it is locked, plus the refusal's words and the open edits.

`editor-session-draft-question.test.ts`: every kind of edit refused while
the question is open and taken after it, and every method of the session, its
assets and its imports either named as looking or refused with the question
shown once and nothing changed or stored.

## Narration

- `narration(itemId)`: the long text's `NarrationFacts` (voice, its audio asset id `audioId`, length, the read-along text from the newest bytes or the page's state, the `synthetic` mark and the `voiceCredit`, `""` for none, `words` (`"sign"` or null for the screen) and the text's `view`), or a refusal.
- `editNarration(itemId, change)`: one `NarrationChange` as one undo step (`narrationEdited`), answering `edited`, `unchanged` or `refused` with a reason; `edited` carries `notBackedUp: true` when the draft could not keep the voice's file.
  - `voice`: a sound file, brought in with `addFile(file, name, ["audio"])`; the same recording again is `unchanged`.
  - `removeVoice`: takes the timing off too.
  - `timing`: compact JSON, at most `TOUR_TIMING_MAX_BYTES`, only with a voice.
  - `removeTiming`: keeps the voice.
  - `synthetic`: marks the voice synthetic or a person's; `voiceCredit`: who speaks it, stored by `normalVoiceCredit` (`../voice-credit.ts`: trimmed, single-spaced, cut to the format's 200 letters; empty takes the field off). Both only with a voice (refused in words otherwise), the same value again is `unchanged`.
  - `words`: where the words show while the voice plays, `"sign"` (on a reading sign while it can be read, else in the box at the bottom) or null (the box, the default: the field is taken off). Only with a voice (`NO_VOICE_FOR_WORDS`) and `"sign"` only on a text shown as a reading sign (`WORDS_ONLY_ON_A_SIGN`); the same value again is `unchanged`; a timing removed or replaced keeps it.
  - A new voice is a person's with no credit (`synthetic: false`): the editor has no speech tool of its own, so every voice is a file brought in. A replaced voice is one too: its new recording may be another speaker, so the edit clears the old "Spoken by" credit and the synthetic mark (never crediting a new speaker with the old one's name), and its one undo step brings both back with the old voice. The Narration section says so (`voiceReplacedClears`).
  - Every narration an edit writes carries its credit in the stored form, so a tour opened with a credit written loosely (the format takes one as written) still takes every narration edit; the first stores it normalised.
- Story-block long texts are refused. The voice and the timing are written in the same save as the tour that names them.

## Files brought in

- One files table (`files`, asset id to Blob) for every file's bytes the session holds; no other map of bytes.
- `addFile(file, fileName, kinds?)`: reads the file at once (`readTourFile`, `tour-files.ts`) - a dropped `File` moved or deleted later does not matter - a picture without its metadata (location, time and the rest taken out before anything stores it; one that cannot be read so is refused), checked against the caps on `tourBytes()`, named by its sha256. Bytes the tour holds already (an asset of that id, or a signed tour's entry of that hash) are that asset, nothing added - unless a save that landed while the file was read, or while the draft stored its poster, left it out as one nothing used: it is a new file then. Each new file (and a video's minted poster) goes into the table and the draft (`saveAsset`, before the asset is listed, so before any record naming it), then `assetsAdded`. Answers `{ kind: "added", asset, poster?, backedUp }` or a refusal in words; `backedUp` false when the draft did not keep it.
- `fileReaders` (input): `measureModel` (a model's largest side; 0 refuses it as showing nothing) and `videoLookOf` (a video's poster and length, one element), the page's browser readers; absent in a test, a model is taken unmeasured and a video without a poster.
- `addedBytes()`: what the next save adds to the written file (`saves.addedBytes`, the snapshot's rule): the files brought in, the timing texts and the copied or restored photos' pictures it lacks, less the old entries a smaller file replaces (so below zero when a swap saves more than the rest adds). `tourBytes()`: the newest written file's size (the opened entries' before a save) plus `addedBytes()` - what the caps are judged on. `nextSaveBytes()`: the same, but only the added bytes the write keeps (`saves.addedBytes(state, true)`: a file nothing names any more, after an undo whose redo a later edit dropped, is left out) - what the autosave's cap is judged on, both ways: after every edit (`judgeAutosave`) and when a save target comes (`attachTarget`; the tour's size, not the attached file's, which differs once a copy was saved before the target came).
- `contentOf(path)`: a file brought in, by the id its entry names (`content/<id>.<ext>`), for a preview before a save writes it. By id, because a placed picture's inline `imageAsset` keeps the path it had before a swap: that path reads the smaller file.
- `swapAsset(id, { blob, path, width?, height? })`: a smaller file in place of an asset's under the same id. Judged first by the document's own rule (`assetOptimized` run on the current state), so a refused file never reaches the table; then the table holds the new bytes and the record is listed at the new path. The next save writes the new entry and removes the old one; a save already running writes the original. Answers `{ kind: "swapped" }` or a refusal in words. Not yet followed by the draft. A re-drop of the original bytes finds the swapped record (`knownFile` prefers `addedAssets`).
- Tests of a `restore` that throws, and of an undo after a Restore and a save: `editor-session-broken-restore.test.ts`.
- `restore(offer)`: the offer's `files` go into the table before the records are dispatched; a record naming a file held nowhere is skipped.
- Tests: `editor-session-swap.test.ts` (a save before and after a swap, a swap before the first save, a save running when the swap lands, the refusals, `nextSaveBytes` and `tourBytes` after a swap, a placed photo's old path and its copy, the draft rollback of a refused swap); `editor-session-overcap.test.ts` (a sound over the entry cap that may be made smaller comes in, every save is refused in words naming its file until a smaller file replaces it, and a reload that restores the large file is refused the same way); `editor-session-files.test.ts` (the table, the refusals, one file for two narrations, a put that fails, a reload with its file, and a property over voices, removals and undos: the reloaded document equals the one shown and every named file is in the save).

## `swapAsset` with a draft, and restoring a swap

- `swapAsset` is async: judged by the document's rule, written to the draft (`EditorSessionDraft.swapAsset`, with the new record), judged again, then the files table and the document take it in one synchronous step. Without a draft it is taken before the first await. `backedUp` false: the draft could not keep it. When other bytes of the same file were brought in while the draft was written (a moved tour's `commit`), the draft is written once more, since it took those last.
- A swap never starts while the draft question is open. When the question opens while the swap's write to the draft runs, the draft is written back to the standing record and bytes and the swap answers a refusal, so the shelf queues the file again; document, table and draft agree.
- `restore`: an offered file whose id the written tour lists is a smaller file for that asset. It is left out of `restored.assets` and dispatched as `assetOptimized` after the rest, counted among `changed`. Like one made here it is no step: an undo leaves it.
- `restore` puts every restored file the document lists back on the shelf: a plain file as `added` (queued again, so an over-cap file is made smaller and the save stops refusing once it lands) unless the creator chose "use the original" for it (`originalChosen`, kept in the draft by `swapAsset`'s third argument): that one comes back kept, with the original-used words and a retry (`shelf.originalKept`), a smaller file with its kept original as optimized (`shelf.restored`, the original loaded from the draft's bytes, else from the opened file's entry, and a made model's level of detail as the draft kept it: the shelf's swap hands it over, `swapAsset` writes it with the smaller file). A smaller file at the same path that is not smaller is left off.
- A save resolves with `wrote` (id to the Blob it wrote): the page hands it to the draft's `landed`, which spends an entry only when its own bytes were written.
- The save's refusal of an over-cap file says it is being made smaller only while the shelf has a job queued or running for it (`shrinking`); otherwise it says nothing is, and what to do.
- A placed picture embeds its `imageAsset` record, which keeps the old path after a swap (the written tour is right: a reader inflates the record from the manifest by id). `contentOf` resolves by id, and a copy of a photo (`copiedObject`) takes the record `addedAssets` holds, so its entry gets the new file's extension. A preview keys its cache on `assetSwaps`, not on the inline path.
- A swap the second check refuses after the draft wrote it (the open was replaced, or the asset left the tour) is taken back out of the draft: the draft gets the record that stood before. Not when the document already lists the same record (the same swap landed meanwhile): the draft agrees then.
- Tests: `editor-session-swap.test.ts`.

## The asset shelf

- `shelf: AssetShelf` (`asset-shelf/asset-shelf.ts`), created per session on the session's store. Input `optimizers?` (default `ASSET_OPTIMIZERS`) and `optimizerHost?` (default a lazy Worker host, `createOptimizerHost(spawnOptimizerWorker)`, which spawns nothing until a row runs).
- `imports: ModelImportRunner` (`model-convert/model-import-runner.ts`), on the same store: a glTF or zip dropped is converted in its own Worker (input `importHost?`, default `createModelImportHost()`, spawned on the first conversion and let go after each), shown as an import row on the shelf. The page closes it with the shelf.
- Creating the session clears the shelf and adds every asset of the written tour as `opened`, idle, sized from its archive entry: an opened tour's files are made smaller only on `shelf.optimizeTour()`.
- `addFile` puts a NEW file on the shelf as `added` (a file already in the tour is not added twice), unless it is kept as made (`asMade`).
- A declared character's pictures go on the shelf kept, never queued (`shelf.addAsMade`): when declared, from an opened tour, from a restored draft (`keptAsMade`). The shelf shows them as ONE entry named after him (`selectShelfRows`). Its Delete (`deletePlan` / `deleteFileAndUses` on either of his files) takes him out with his files as one step, "Deletes the character and its 2 pictures.", refused in `characterRemoveRefusal`'s words while an item names him; it offers no Replace.
- The shelf reads bytes from the files table, else the opened archive's entry; it swaps through `swapAsset`; its cap is the entry cap less margin, as the save's.
- Tests: `asset-shelf/asset-shelf.test.ts` (the runner), `editor-session-shelf.test.ts` (the wiring), `editor-session-shelf.property.test.ts` (a real draft; any order of a voice brought in, an opened picture made smaller at its own path, job ends, use the original, retry, saves awaited or still running, undo, redo, a reload and a crash: every save writes each listed asset at its path with bytes of its type and, for a picture, of its listed size, nothing unlisted; a reload brings back the same named assets and bytes; every file brought in is on the shelf).

## Characters

- `characters()`: the declared characters of the open tour.
- `declareCharacter({ name, image, frames })`: mints the character's id
  (`newObjectId`; an id from elsewhere, such as the device library's, never
  enters the tour), brings his four poses and then his picture in as image
  files kept as made (`addFile`'s `asMade`: hashed, kept in the files table
  and the draft, on the asset shelf only kept, so no optimizer re-encodes the
  sheet his poses are cut from) and declares him as one step. Refuses
  (`{ kind: "refused", reason }`) before bringing anything in when the
  name or the cap refuse it, before the picture when the same four poses
  are declared already, and when a file is not a readable image; on
  success `{ kind: "declared", character, backedUp }`.
- `removeCharacter(id)`: one undo step, refused while an item names the
  character; his shelf entry goes with him and comes back with the undo
  or `restoreCharacter` (the shelf puts back a card the tour names again).
- `characterImage(id)`: the blob of a declared character's picture, from
  the files table or the tour's own content.
- A restore brings the recorded characters back with the other settings.
- Tests: `tour-document-parity.test.ts` (declare, reload, restore, save)
  and `declared-characters.test.ts` for the document rules.

## Characters list and story cards

- `restoreCharacter(character)` declares again a character that was just
  removed (the Characters list's Undo). It is refused in the same cases as
  `characterRefusal`.
- `addCharacterToStory(storyId, characterId, groundAt?)` adds the declared
  character at the end of the story (`newCharacterEntry`: a 3D character,
  view `speak`, at the free spot of the story's station, `freeStorySpot`:
  clear of its free items, those placed since the last save included, and
  of its stories' entries, on the ground there by `groundAt`, the anchor's
  height where none has loaded or none is given), as one undo step. It is refused, with the reason, when the story or the
  character has gone in the meantime.
- Tests: `editor-session-characters.test.ts` (minted ids, the same
  character twice, the remove refusal while an entry names him, the
  story entry's view and spot, two characters of one story apart, a
  story's character clear of a free one and on the ground, the pictures
  as one kept shelf entry with an image optimizer set, also after a
  draft's restore and from an opened tour; the entry's delete with its
  undo, its refusal while he speaks, Remove and restore taking it off
  and back).

## `moveViewpoint`

- `moveViewpoint(id, geo)` writes a picture's viewpoint where the 3D view's handle was let go: `geo` is read into the frame of the station the picture is in now (a moved picture's new one, a new picture's too) and passed to `viewpointAt`, so the facing follows the handle's heading and pitch, lens and depth stay. One dispatch, one undo step.
- Refused, with nothing written, for an unknown id, a block that is no picture, and a picture without a viewpoint ("This picture has no viewpoint to move yet."). It shares its write path with `editPictureViewpoint` (`writeViewpoint`), so an unchanged viewpoint dispatches nothing.
- Tested in `editor-session.test.ts` ("moves a picture's viewpoint where its handle was let go, as one step").

## `moveStoryEntry`

- `moveStoryEntry(id, geo)` writes a story's posed entry where the 3D view's disc was let go: `geo`'s position is read into the station's frame, the entry keeps its own rotation (the disc does not turn it), and `stationEdited` with `storyPose` writes it in its story in place. One dispatch, one undo step.
- Refused, with nothing written, for an id no story holds ("no such story" wording), a spot off the map, and a pose beyond the format's reach ("It cannot go that far: a story's entry must stay within ... km of its station.").
- Tested in `editor-session-stations.test.ts` ("moveStoryEntry moves a story's entry in its story as one step, its facing kept").

## The inspector's edits

`editText`, `editBlockField`, `editBlockView`, the picture's tag,
`editModel`, `setExtent` and `editStation` decide nothing themselves: each
asks its rule in `inspector-write-rules.ts` (what to write, what the undo
calls it, or the refusal's words) and dispatches the answer. The AR
creator page writes by the same rules, so a rule is changed there, never
here. The session adds only what is its own: which models were placed in
this session, and a refusal when the document did not take the edit.
`NOT_IN_TOUR` is exported again from here for who reads it with the session.
