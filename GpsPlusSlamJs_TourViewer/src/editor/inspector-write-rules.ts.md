# inspector-write-rules.ts

## Purpose

What one typed edit of a station or an item makes of the tour as it
stands: what to write, what the undo calls it, or the sentence the creator
reads when it is refused. Pure: no DOM, no store, no dispatch.

Two pages write by these rules: the desktop editor's session
(`editor-session.ts`) and the AR creator page's commands
(`../ar-edit/ar-edit-commands.ts`). A rule lives here once, so both write
the same tour and refuse the same input with the same words.

The rule of one field stays where it was; this module chooses among them
and names the step:

- a pin's text: `pinTextChange` (`../tour-document.ts`);
- a block's fields: `blockFieldEdit` (`block-fields.ts`);
- a model's own edits: `applyModelEdit` (`model-edits.ts`);
- a station: `stationEditChange` (`../tour-document.ts`).

## Public API

Each rule takes the document's state first; `null` means that no tour is
open any more, and is refused with `NOT_IN_TOUR`, as an unknown item is.

- `InspectorWrite` - what an edit comes to:
  - `{ kind: "item", before, after, what }` - the item `after` replaces
    `before`, as one step the undo calls `what`;
  - `{ kind: "station", stationId, edit, what }` - an edit of a station;
  - `{ kind: "unchanged" }` - it would change nothing;
  - `{ kind: "refused", reason }` - in words, nothing written.
- `pinTextWrite(state, id, text)` - a free pin's text.
- `blockFieldWrite(state, id, field, value)` - a field of a free block, or
  of a block that a story shows: that one is a station's edit
  (`storyText`), checked by the free block's rule first so its refusal
  has the same words. A free pin's `caption` goes by `pinTextWrite`. A
  field the block does not have here is `unchanged`.
- `blockViewWrite(state, id, view)` - a free block's view, one of
  `TOUR_FREE_BLOCK_VIEWS`. A picture or a video without a viewpoint gets
  its first one when the view is seen from one (`mintViewpoint`), standing
  in front of the item's pose. A model is refused: its view is
  `modelWrite`'s. An item in the ground comes out onto it for a view that
  lies on it (`onItsGround`), and for a lower one until as much of it shows as
  a finger must leave (`seenOverGround`).
- `pictureTagWrite(state, id, shown)` - a hidden tag is written as
  `showTag: false`, a shown one as the field's absence.
- `modelWrite(state, id, edit, explicitView)` - one `ModelEdit`.
  `explicitView` true: no first or last note switches the view.
- `createDefaultViews()` - the models whose view is still nobody's choice:
  `placed(object)`, `explicitView(id)`, `edited(id, edit, decision)`. One
  per editor session. A model counts only from its placement in the session
  until its view was chosen (the chip already pressed included; a refused
  view is no choice).
- `extentWrite(state, id, value, groundStays?)` - a block's size, within the
  bounds of its view's placement row; also gives the `field` and the `value`.
  An item in the ground that is made smaller takes its depth along
  (`resizedInGround`), unless `groundStays`.
- `stationWrite(state, stationId, edit)` - a `StationEdit`; a station the
  tour lacks is refused with `NO_SUCH_STATION`.
- `stationPoseOf(manifest, id)` - of `manifestToWrite`, so that a moved item
  is read where it stands now: an item's pose in its station's frame,
  its folders composed in; the anchor's for an item no station holds.
- `objectName(object)`, `stationName(frame)` - how the undo's words name
  them.
- `NOT_IN_TOUR`, `NO_SUCH_STATION`, `NOT_APPLIED`, `STATION_REFUSALS` -
  the sentences other code of the pages says too.

## Invariants & assumptions

- No rule throws for an unknown id, a closed tour, or a value that is no
  number: each answers with a refusal.
- No rule changes an item's pose. A station's edit may: `storyPose` and a
  story character's `facingDeg` are fields of `StationEdit`.
- `before` is the item as the tour holds it when the rule is asked; the
  caller writes at once, or asks again.

## Examples

```ts
const write = blockFieldWrite(state, "wall", "title", "The tower");
if (write.kind === "item") {
  store.dispatch(
    tourDocumentActions.edited({ object: write.after, what: write.what }),
  );
} else if (write.kind === "refused") say(write.reason);
```

## Tests

- `inspector-write-rules.test.ts` - each rule's write, its words and its
  refusals, over a tour with an item of every kind
  (`../test-support/inspector-tour.ts`).
- `editor-session*.test.ts` - the same rules through the session.
- `../tour-document-parity.test.ts` - the two pages against each other.
