# ar-edit-commands.ts

## Purpose

The inspector's edits as the AR creator page makes them: the part of the
desktop editor's commands (`ShellEditCommands`,
`../editor/editor-shell/shell-edit-commands.ts`, a type import only) that a
creator standing in the scene uses. The inspector drawn from those
commands can then write on the phone exactly as it does on the desktop.

What an edit writes, what the undo calls it and its refusals come from
`../editor/inspector-write-rules.ts`, which the desktop's session asks
too. This file adds only what is the phone's: the write through the
page's document handle (`../creator-document.ts`), the recording's log,
and the outcome in words.

`ar-sheet.ts` wires it to the AR sheet.

## Public API

- `createArEditCommands(deps): ArEditCommands`
  - `station(stationId, edit)` - a station's own fields, or a text of its
    story;
  - `text(id, text)` - a pin's text;
  - `block(id, field, value)` - a field of a free block, or of a block a
    story shows (then its station's edit);
  - `view(id, view)`, `pictureTag(id, shown)`;
  - `model(id, edit)` - its view, notes, sections and clip; no first or
    last note switches the view (`explicitView` true);
  - `scene(edit)` - an item's size (`{ kind: "extent", ref: { kind:
"block" } }`, with `groundStays` from the fingers).

  Each returns `"written"` or `"refused"`, never `"waits"`: while the
  draft question stands an edit is refused here. An
  edit that changes nothing counts as written, as on the desktop: the
  field takes the tour's text again.

- `ArEditCommandsDeps`
  - `ctx` - the page's `store`, `tourDocument` and `arSessionGeneration`;
  - `log(action)` - each edit that landed, as an action for the recording;
  - `report(report)` - what became of an edit at once, see below;
  - `written(writes, outcome)` - `ObjectEditing.announceWritten`: how an
    edit reported as `saving`, or the Undo of one, ended once its draft
    writes did. Called right after that report, so the page knows which note
    is this edit's: "Saved …" never covers a newer note, "Changed …, but …"
    without a backup copy is always said;
  - `changed()` - the tour changed: redraw previews and panel;
  - `pictureKept(id)` - `ObjectEditing.pictureKept`: whether the draft can
    read back a record of the item. A rejection counts as no.
  - `offerUndo(offer)` - optional: an edit was just written, and
    the page's Undo (`../creator-undo.ts`) can take it back, named as the
    desktop's Undo names it (`the view of "Gate"`). Its `run` reports
    "Undoing …", then "Undone: …" or that it has no backup copy, and "The
    next Finish saves this in the zip." when a Finish wrote the edit before
    it was taken back. Refused (a Finish runs, a picture is gone) it says
    why and gives null.
- `ArEditReport` - `{ kind, text }`. `kind` is `saving` (its end follows
  through `written`), `unchanged` ("Nothing changed.") or `refused` (why).

## Invariants & assumptions

- **One edit changes a pose:** a view that lies on the ground raises an item
  that was pushed into it (`blockViewWrite`). One placed in this visit gets its
  placement raised by as much, in the same step, for it is drawn there and the
  visit's end makes its geo from it. Every other pose in AR is written by
  `../ar-pose-write.ts` alone, through the visit's alignment and its code.
  `scene` refuses every edit but an item's size, and `station` refuses
  `storyPose` and a story character's `facingDeg`, which the desktop
  writes.
- A picture or a video switched to a view seen from a viewpoint gets its
  first viewpoint from where the item stands then. The settle of the visit
  the item was placed in corrects that viewpoint with the item
  (`../station-points.ts.md`).
- **Every edit offers itself to the one Undo**, which takes back
  the tour's last step only. It outlives the visit: no edit here goes
  through an alignment. An Undo is logged as the edit back: an item as it
  was, a station's changed fields as they were (null for an absent text). Of a
  radius it names `foundRadiusM` only: `activateRadiusM` follows from it in
  every edit, so a replay computes it again. A
  text of a station's story offers none: that way back names the station's
  own name, description and radius only.
- **Every write goes through** `tourDocument.edit` or `.editStation`: one
  undo step.
- **Refused while a Finish rebuilds the zip** (`refusedByFinish`,
  `../finish-status.ts`), before the rule is asked.
- **"Saved" means the draft can give it back**: every draft write of the
  edit landed, and a captured photo's picture is kept.
- **Nothing is said of an edit that is gone.** Undone, its item or station
  deleted, or the tour closed before its backup ended, an edit has empty
  words as its outcome, whether the backup landed or not: the change that
  took it away has the last word.
- **No edit waits for the draft question.** While the draft of the tour is
  being read, undecided or being deleted, every edit is refused before its
  rule is asked, with what to do first (`refusedByDraft`,
  `../draft-edit-gate.ts`). An edit carries the whole item, built from the
  item as it stands, so one let through later would write over an earlier
  change that waited, and a value typed back would read as "Nothing
  changed.".
- Logged as `tourAuthoring/objectEdited` (an item) or
  `tourAuthoring/stationEdited` (a station), `surface: "ar"`, with the
  visit and the time of the edit.
- Imports nothing of `../editor3d/`, and from the editor's shell only
  types, so a page that loads it loads no editor.

## Examples

```ts
const commands = createArEditCommands({
  ctx,
  log: (action) => arStore.dispatch(action),
  report: ({ text }) => editing.announce(text),
  written: editing.announceWritten,
  changed: syncPreviews,
  pictureKept: editing.pictureKept,
  offerUndo: undo.offer,
});
commands.block("wall", "title", "The tower"); // "written"
// report: Saving the title of "The tower"…
// report: Saved the title of "The tower" - it goes into the zip when ...
```

## Tests

- `ar-edit-commands.test.ts` - each command written, not backed up, and
  refused during a Finish and while the draft question is open; unchanged and refused edits with their words; the pose
  edits refused; the log; two edits
  whose backups end in the other order; an edit undone, or its item gone,
  before its backup ended; the Undo: offered for
  every edit, each put back whole, a station's logged field by field, none for
  a story's text; its words with and without a
  backup and after a Finish, its log, refused during a Finish.
- `ar-inspector-model.property.test.ts` - each button and field the AR
  inspector draws is taken by its command here.
- `../tour-document-parity.test.ts` - against the desktop editor's
  session: the same tour and the same refusals.
