# object-editing.ts

## Purpose

Editing placed objects: the object list's actions - Edit text, Move to
the ring, Delete -
and the selection a tap in AR makes. The model is the shared tour
document (`tour-document.ts`) through the page's handle
`ctx.tourDocument` (`creator-document.ts`): an edit, a move and a
delete are its actions, an Undo is its undo - the desktop editor's rules,
draft writes and history. Wired by `creator-setup.ts`, drawn by
`object-list.ts`.

## Public API

- `AuthoringObject` - one object as the creator sees it now (the
  document's `CreatorObject`: `documentObjects` with this page's entry
  joined). The rule for a pin's text (`pinTextEdit`, `object-edits.ts`)
  is asked through the document (`pinTextChange`, `tour-document.ts`), as
  the desktop editor asks it; this file wires the
  document to the store's log, the scene and the list's sentences.
- `wireObjectEditing(deps): ObjectEditing` - binds the list's handlers.
  - `render()` - redraw the list (cheap when nothing changed).
  - `select(id | null)` - a tap in AR (the id `object-pick.ts` returned).
  - the list's `deselect()` handler - the card's X: clears the selection,
    same note rule as a tap.
  - the list's `edit()` handler - `deps.openSheet`: the page opens the
    sheet about the selected item. Without it "Edit" does nothing.
  - `remove(id)` - delete an item, with its Undo: the one path behind the
    page's row, the card's menu and the sheet.
  - `selected()` - the selected id or null, read from the page's store
    (`creator-selection-slice.ts`, `selectCreatorSelected`): `select`,
    X, a delete and `reset` dispatch `creatorSelection/selected`, and
    no closure keeps a copy, so the previews, the ring and the place
    buttons (`creator-setup.ts`) read the same value from the store.
    `deps.selectionChanged` is told after a tap or X changed the
    selection, so the place buttons follow object mode. A delete and
    `reset` do not tell it: the page renders its readout on every change of
    its store. A render drops a selection whose object the
    document no longer holds, so an undo bringing the object back selects
    nothing.
  - `objects()` - the document's objects now.
  - `pictureKept(id)` - whether the draft can read back a record of the
    item: false for a captured photo without its picture beside it. A
    picture not read yet is read first (as for a selection), and the
    photo's record saved again with it (false when that did not land, or
    the photo was not edited: ask after the edit). True for every other
    item, and for a photo whose picture is at hand. What an
    edit made elsewhere (`ar-edit/ar-edit-commands.ts`) asks before it says
    "Saved".
  - `shownObjects()` - the objects as the AR scene shows them: while a
    finger's move waits for the answer to its question, its item stands at
    the new place. What the previews draw and what the next finger takes;
    everything else reads `objects()`.
  - `editPose(id, change, kind)` - write a finger's `move`, `turn` or
    `lift` of an item, the way "Move to the ring" is written. `"written"`;
    `"asking"` (a move into another station's circle: nothing is written
    until the list's question is answered); `"refused"`, said in the note.
    Whether the item can do it is the caller's to know
    (`ar-edit/ar-item.ts`).
  - `refusesGesture(id, kind)` - whether a finger's edit is refused now,
    said in the note: a Finish runs, the draft question is open, a move
    waits for its answer, the item is gone, or the AR setup does not run
    (for a `size`: no session).
  - `reset()` - a tour closed: selection and note go.
  - `endVisit()` - a visit ended: the same, but a move still waiting for its
    answer is said to be not made ("The photo was not moved.").
  - `announce(text)` - show `text` as the list's note, held as an action's
    outcome is: why the AR strip's Undo of a settle was refused
    (`creator-undo.ts`).
  - `announceWritten(writes, outcome)` - say how that Undo, or an edit
    in the AR sheet (`ar-edit/ar-edit-commands.ts`), ended, as any
    action's outcome (below); settles as `writes` does, false when it throws.
  - `report(text)` - the same, for a report the creator did not cause
    (`creator-previews.ts`'s items not shown in AR); `text` is a function
    that words the note. It waits:
    - while an outcome with an Undo is held, so it never takes a held Undo
      away;
    - while an action's draft writes run (a text, a Move, a delete, the
      undo of either or of a settle), whose outcome would replace it before anybody read
      it. It then follows the hold of that outcome, or is said at once when
      the action ends without one. The wait of a change for the draft
      question is not one of these: that answer can take minutes.
  - A waiting report is said when the hold ends, also when an action
    without words ends it (a text saved unchanged). The newest report wins,
    said or waiting, and `reset` drops it. It is worded when it
    is said, not when it arrived: an outcome within the hold (an Undo
    that took the item away) is in it, and an empty note says nothing.
- `NOT_BACKED_UP`, `SAVED_SUFFIX` - the shared tails of an outcome ("this
  device could not save a backup copy ...", "it goes into the zip when you
  save the tour."), also `creator-undo.ts`'s and the AR edit commands'.
- `ObjectEditingDeps` - the creator setup's state and callbacks: the
  session object, the store, the view, the world group, `sessionLive`,
  `placementAllowed`, the optional `noteMoved` (a move is a new placement
  for the settle's per-moment alignment; the pick it had comes back as a
  `ParkedPick`, for an undo), the optional `settleLate` (a Move that
  waited landed: its visit may have settled without it), `settleInputs` (the level in hand, this visit's
  measurement and sighting, the GPS accuracy), the stored codes, the
  optional `loadPicture` (a hosted photo's picture from the open file,
  kept when the photo is selected, for a Move, and at its delete, for an
  Undo after a Finish), `schedule`
  (the app's one-shot timer seam), `syncPreviews` and
  `renderAuthorReadout`; the optional `offerUndo`
  is handed each delete once the document took it, as an `UndoOffer` named `delete <name>`
  whose run is the same `undoDelete` as the note's, and each move the
  document took, as `move <name>`. No draft writes: the document's listener writes
  the draft (`creator-document.ts` `follow`), and each change's
  `backedUp` says whether they landed.
- `OUTCOME_HOLD_MS` (8 000) - how long an outcome stands against a tap
  that only selects, and how long a delete's Undo is offered (see below).

## Invariants & assumptions

- **One record per id**, held by the document: an edit or a move of a
  hosted object is the slice's `edited` / `moved`, which replace the
  record with the SAME id (the serializer rejects duplicate ids).
- **A delete is a tombstone only when the written tour carries the id**
  (the slice's `deleted`; the draft gets `deleted:<id>`); an object that
  exists only on this device is dropped and its draft files are removed.
- **The slice's guards answer first** (`objectFits` for an edit or a
  move): a refused change is said in words ("could not be changed here",
  "That spot is too far from its station"), never applied.
- **A Move that crosses into another station's circle asks in the list**
  (`moveQuestion`, `move-question.ts`; `window.confirm` is unavailable in
  an XR session): the row shows "Asking…", and nothing is written until
  the answer, so a reload meanwhile finds the item at its old spot. Yes
  changes the station in one step, No keeps it where the reticle put it,
  and the note says which (`moveNote`). A selection of another object, a
  `reset`, an edit of the tour or a new visit under the question withdraw
  the Move, unwritten and said. While it asks, the item's other actions
  (Edit, Move, Delete) are off, as for any busy item: the question names
  this item, so a Delete under it would leave Yes and No about an item that
  is gone. The question's own buttons answer it; the card's X and a tap that
  selects something else (or nothing) withdraw it, said as "The photo was
  not moved." The visit's settle goes through `creator-document.ts` and
  never asks.
- **Every item whose drawing follows its pose can be moved**
  (`movesWithPose`, `placement/placement-rows.ts`), whatever its kind, and
  every sentence names it: a short text by its quoted text, any other by what
  it is ("the photo").
- **A moved photo is backed up with its picture.** A Move makes a hosted
  photo a record of the draft, and the draft's reader drops a captured
  photo's record that has no picture beside it. So a selection reads the
  picture into the document's side table. A Move made before it was read is
  said to have no backup copy; when the picture arrives the document saves
  the record again with it, and the note says that the Move is kept, unless
  a newer note stands. When another change followed the Move, the note that
  it "could not be backed up" goes instead, and a delete's Undo beside it
  stays until its hold ends. A picture that cannot be read leaves it
  without one, though the Finish still writes it.
- **One flow writes every pose edit in AR** (`editPoseOf`, `writeEdit`,
  `undoEdit`): the list's "Move to the ring" is one caller, whose target
  is the ring. The ring lies on the ground, so an item that stands in the
  ground (`groundM`, times its folders' scale) comes to stand as deep under it.
  Any other gets the height that the fingers' layer says (`heightAtRing`,
  `ar-edit/ar-ground.ts` `heightOn`): one that hangs keeps its height over the
  ground, one that stands is put on it. While that layer is not loaded, the
  pose goes to the ring's own height. The sentences are the kind's (`pose-edit-words.ts`).
- **A finger's edit is refused, not held, while the draft question is
  open.** It was made against what is drawn now, and the question is out of
  sight in AR. The ring's Move waits for it, as before.
- **A finger's turn or lift is written as `ar-pose-write.ts` decides**: with
  a placement it is one like a move's, logged as `objectMoved` with `edit`
  and settled at its own moment; without one (a lift of an item at its geo, a
  turn in a code's frame) it is an edit of the geo (`objectEdited`), and no
  settle touches it.
- **A finger's move that asks is shown where the finger put it** until the
  answer. Withdrawn (a selection, a change of the tour, the draft question,
  the visit's end), the item is drawn at its stored place again.
- **One question at a time.** While one is open, a finger's edit and the
  list's Move are both refused with "Answer the question about … first.": a
  second one would take its place, and an item shown at its new place would
  stay there though the tour never got the move.
- **A move takes the settle's alignment** (`writeArPose`,
  `ar-pose-write.ts`): corrected through the code when this visit saw a
  stored code, so
  an item moved in a later visit lands where the code says. The entry keeps
  the new odometry pose and this visit, so the preview is rigid in AR and
  the visit's own settle recomputes it with the rest at the end.
- **A pose edit has an Undo, in the AR strip only** (`creator-undo.ts`): the
  document's undo puts back the pose and the AR placement the edit
  replaced, and the parked pick returns with them, so the visit settles
  exactly as if the item had never been touched. That holds in the visit of
  the edit only, so it is offered in that visit only (`ofVisit`): for an
  item placed in the same visit the undo puts back a pose from before the
  visit's settle, and nothing settles it once the visit is over. Logged
  `tourAuthoring/objectMoveUndone`; "<Name> is back where it stood." (a turn
  and a lift have their own words, `pose-edit-words.ts`) or the
  not-backed-up wording. The parked pick goes as soon as the move is no
  longer the document's last step. No redo.
- **A row is locked until everything that runs for its item has ended**, and
  shows the newest. A finger can edit an item whose edit before is still being
  backed up (it is not refused: the gesture is made already), so each action
  ends only its own busy label, never the one of a later edit or of an open
  question.
- **A row whose change waits for the draft question is locked** until the
  answer, whichever change it is: a waiting text or Move is busy like one
  being saved, and a waiting delete keeps its row, busy with "Deleting…".
  Each carries the item as it stood, so a second change let through after it
  would write over it, or say that it saved an item the delete took.
- **A text or a delete that waits for the draft question** is logged, and a
  delete offered for undo, only when it lands; a delete that another waiting
  change followed is not offered at all, since an undo would take back the
  other. Dropped, the note says "The text of <name> was not changed." or
  "<Name> was not deleted.".
- **An error in what follows a change** (the log, the scene, the readout), at
  the tap or as it lands, is logged and not thrown on (`follow`, exported for
  the other changes of the creator's page): the tour has the change, so
  its row is freed, its outcome said, its Undo offered, and a Move still settled.
  The same holds after an Undo: how it ended is said, a failed backup included.
- **A move that waits for the draft question** (`held`,
  `creator-document.ts`) is logged, given its settle moment and offered to
  the strip only when it lands. Dropped, the note says "<Name> was not
  moved." and none of the three happen. The row shows "Moving…" meanwhile.
  In AR it lands after its visit, whose settle did not see an item of the
  opened file that no change had touched: it is settled as it lands
  (`settleLate`), or it would stay where the tap put it.
- **A late outcome never covers a newer note** (`whenWritten`, the one place
  every action's outcome goes through: a text, a pose edit, a change of
  station, a delete, the undo of either or of a settle). It is said only while the note is
  the one its own action left: a hint said meanwhile is what the creator
  needs now. The exception is a change that waited for the question about
  unsaved work: it says its outcome when it lands, over whatever the note
  says, because the answer was the creator's newest act. An action that starts takes the note over, so of two under way
  the newer one's outcome is the last word; a tap that only selects says
  nothing newer. A backup that failed is always said. Once its tour closed
  (`generation`) nothing of an action is said: the list is the next tour's. The Undo that comes
  with a delete's outcome is offered beside the newer note, whose hold
  starts again with it, and stays beside an older action's failed backup said
  after it: on the page it is the only way back. An action
  whose change is not the last one any more has nothing to say, and its own
  note ("Deleting …") goes.
- **A late settle is no later change** (`creator-document.ts`
  `isLastChange`). What waited together for the draft question lands
  together, and a Move or a placement that landed after its visit is settled
  then, as a step of its own. The change after it is still the creator's
  last, and its outcome is said. **A delete offers no Undo then**, on the strip
  or beside the note: the document's undo would take back the settle and leave
  the moved item at the place of the tap, metres off. Its Undo needs the
  delete to be the document's last step (`isLastStep`).
- **A move's outcome is said only while the move is the creator's last
  change**: an Undo or a later change may come before its backup landed, and
  the note is theirs. A backup that failed is still said after a later
  change ("The move of <name> could not be backed up: ...").
- **A move keeps the object's facing** (`ar-pose-write.ts`): its compass
  heading, bit for bit through the move and the settle, unless it already
  faces the room of this visit (a photo taken in it, an item turned in it),
  whose facing stays the room's.
- **A turn of an item the visit did not move goes through `tour.move` too**:
  it gets a placement of its heading alone (`ar-pose-write.ts`), a settle
  moment and one Undo for all of it. Its log says `keptPlace`.
  In a code's frame it is a change of the geo, logged as `objectEdited`; a
  placement of its heading from before goes with it, and Undo brings that
  back.
- **Logged**: `tourAuthoring/objectEdited` (before, after, surface),
  `tourAuthoring/objectMoved` (before, after, `edit` for a turn or a lift,
  where the item stands in odometry, the basis, the visit and used alignments, the sighting, a refused correction,
  the zero), `tourAuthoring/objectDeleted` (the object, whether hosted,
  surface).
- **Async-UI rule** (CLAUDE.md): the edited or moved row shows its busy
  label ("Saving…", "Moving…") until the draft write settles, then the note
  says "Saved ..." or that this device could not save a backup copy. A
  delete removes the row at once and the note goes "Deleting ..." then the
  outcome. A write that refuses or throws is said, never swallowed.
- **The undo of a delete ends with the visit for an item placed or moved in
  it** (`creator-undo.ts`, `ofVisit`; the page's note then offers none
  either, for a delete that lands or is written after the visit). The
  visit's end settles only what stands then, so the item would come back
  uncorrected for good.
- **Delete has an Undo, not a confirm**. A confirm would
  cost every delete a second tap over the camera; an Undo costs nothing
  unless used. It names its item, as the note beside it can be another
  delete's failed backup. It is offered beside the delete's outcome for
  `OUTCOME_HOLD_MS`, on the page and in AR, and withdrawn when the hold
  ends, when any later note replaces the outcome (single-level undo: it
  undoes what the note says), when the document changed after the delete
  (another open, or any later change: the document's undo takes back the
  LAST step) or when the visit or tour ends (`reset`). While a Finish
  runs (`finishRunning`, `finish-status.ts`) the list is locked, the
  page's Undo is hidden and the actions refuse. A Finish's write
  itself changes no revision, so on the page the Undo outlives it while its
  hold lasts, as on the desktop (the parity row "delete, save, undo the
  delete, save"). In AR a Finish first settles the running visit
  (`settleVisit`), and a re-pose that moves an object is a later change
  that withdraws it (one that moves nothing is no step, the document's
  `putObject`). The tap checks again (`standsAt`): a change that
  rendered nothing since the button was shown makes it take back nothing. The Undo is the document's
  `undone`: the object comes back at its old place in the tour, into the
  scene, the draft (the listener: the record first, the tombstone after,
  both in the draft folder's queue - an Undo cut short leaves the object deleted
  rather than half restored) and the log
  (`tourAuthoring/objectDeleteUndone`). **In AR the note shows no Undo of
  its own**: the strip's persistent Undo
  (`creator-undo.ts`), offered the same delete at once, is the one Undo
  there and outlives the hold; on the page the note's Undo stays. Both run
  `undoDelete` under the same revision rule, so they cannot take back two
  different things. Refused in words while a Finish
  writes (`canStep`) and for a photo whose picture this device no longer
  holds. "Restoring ..." then "Restored ..." or the not-backed-up wording,
  with "The next Finish saves this in the zip." when a Finish wrote the
  delete meanwhile.
  A delete's own outcome ("Deleted ...") is said only while the delete
  is still the creator's last change: the strip's Undo may take it back
  before its draft write lands, and its note must not be overwritten.
  A write that did not land is still said after that, without an Undo:
  "The delete of <name> could not be backed up: <NOT_BACKED_UP>"
  (`authoring-settle.test.ts`).
- **An outcome is held against a selecting tap** (M4 review #6). In AR
  every tap on the scene is a select, which used to clear the note at once
  - before it could be read. A note now stands for `OUTCOME_HOLD_MS`
    through selections; the next ACTION still replaces it at once.
- **Why 8 s** (`OUTCOME_HOLD_MS`). It rests on reading the outcome, then
  reaching its button. The outcomes run 8-17 words; at 150-250 words a
  minute that is 1.9-6.8 s, plus about 1-1.5 s to find and tap Undo with the
  phone held up - 3-8 s across that range, and 8 s covers its slow end
  (the 17-word refused-write outcome at 150 wpm). Common snackbar-with-
  action timings (4-10 s) sit around it. **What would reverse it**: creators
  reaching for Undo after it went (raise it, or keep Undo until the next
  action), or a held note read as describing the newly selected object
  (lower it).
- **Refused while a Finish rebuilds** the zip (`refusedByFinish`): the rebuild has read the
  document, so a change then would be in neither the zip nor the list.
- Edit text trims the text; an empty text changes nothing and says so.

## Known gap

- A visit's own settle that waits for the draft question with the changes
  before it still counts as a later change: a delete that lands before it
  has its "Deleting …" note cleared, but its outcome is not said. Only the
  settle of a single item that landed late is passed over; a visit's settle
  also corrects codes and has an Undo of its own.

## Examples

```ts
const editing = wireObjectEditing({ ctx, arStore, view /* ... */ });
editing.select(seams.pickObjectInView(targets)); // a tap in AR
editing.render(); // from the panel's render
```

## Tests

- `object-editing.test.ts` - `authoringObjects` (and a property that it
  lists exactly what `applyObjectChanges` writes), `upsertPlaced` (the
  shared list functions the document builds on).
  An undone delete does not select its object again, and says how it ended
  though the scene cannot be drawn.
  "wireObjectEditing report": a report keeps a held Undo and is said
  when the hold ends, an action without words included; one that waited
  through an Undo is worded then, and says nothing once nothing is missing;
  a delete's Undo stays beside an older action's failed backup, not after a
  later change;
  its button names the item it restores; nothing of a closed tour's action is
  said in the next tour's list, dropped or refused ones neither;
  it waits for the outcome of a delete, an edit and an Undo being written,
  and is said after a write without one; an older one is never said after a
  newer one; a reset drops it.
  "wireObjectEditing pictureKept": one read, waited for; at
  once for a picture already read; false when the read or the record's
  second save fails; true for an item whose record needs no picture.
- `tour-document-parity.test.ts` - the phone's edit, delete and undo
  write what the desktop's do, an undo after a Finish included.
- `authoring-settle.test.ts` "editing placed objects, through the composed
  setup" - hosted objects rendered and listed, an edit in place with its
  log, the in-progress and final states with a held and a refused draft
  write, a hosted delete as a tombstone, a local delete, a move through the
  code correction in a later visit, "the undo of a Move" (the settle after
  it equal to the settle alone, swept over the GPS extent and the alignment
  changes; the strip's words, log and withdrawal; a refused write; a scene
  that cannot be drawn; a move
  that waited, dropped and landed), a moved pin keeping its facing under
  a turned alignment and through the settle, and the tap-select; Undo of a hosted
  delete (list, scene, draft, log), of an edited hosted pin with its edit
  and of a local pin with its record, its expiry at `OUTCOME_HOLD_MS`,
  Delete's "Deleting…" and Move's "Moving…" with their refused (and
  throwing) writes, an outcome held through a selecting tap, and the
  X letting the selection go with the place buttons back
  (`authoring-settle.test.ts`).
- `authoring-settle.test.ts` "a late outcome after a newer note" - for each
  action, on a slow draft store: the outcome said while its own note stands,
  the newer note kept, a failed backup said over it; the last of two actions
  under way; the page's Undo of a delete beside the newer note;
  "Deleting …" gone when another change followed. "a change that waited with
  a Move of a visit that is over": its outcome said, a delete's without an
  Undo; an error at the tap or as a change lands
  logged, the row free and the item settled, a placement's too, and by a
  scene that throws at every draw. "the undo of a settle, being
  written": a report waits, a newer note stays, a failed backup is said.
- `authoring-settle.test.ts` "a finger's edit of an item" - through the
  composed setup: the item given to the finger where the scene draws it;
  each edit written, read back and settled; the settle after one Undo equal
  to the settle without the edit; the settle at the edit's own moment; the
  Undo gone with the visit; the words, the log, the refusals; the row locked
  while a second edit runs or asks after the first one was backed up; a move that
  asks, answered and withdrawn.
- `playwright-tests/object-editing.spec.js` - the page's Undo button and
  its withdrawal when the hold timer fires.
