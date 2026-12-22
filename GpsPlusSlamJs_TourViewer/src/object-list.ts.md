# object-list.ts

## Purpose

The creator's list of the tour's objects: every object the tour will
carry - the hosted zip's and this device's - with **Edit text**, **Move to
the ring** and **Delete**. A pure model half and a DOM half.

## Public API

- `objectListModel(state: ObjectListState): ObjectListModel` - pure.
  - `state.entries` - `{ object, hosted, changed }` per object, in the order
    the Finish writes them (`object-editing.ts` `authoringObjects`).
  - `state.codes` - the stored codes' geo; each row says how far the object
    is from the nearest one ("11 m from the code", whole metres).
  - EVERY object gets exactly one row, whatever its kind and view: no filter here can drop an item (`placement/list-rows.contract.test.ts` holds this for a document of every kind and view, free and in nested folders). Where it stands is offered only for a view the world shows (its placement row is `posed`, `placement/placement-rows.ts`): a card (a free video, say) has no code distance and no Move.
  - `state.inAr` - on the page every row is in `rows`; in AR `rows` holds
    only the selected object (none while nothing is selected, with
    `SELECT_HINT`), and there is no heading.
  - `state.busy` - an action in flight per id (its busy label); `locked`
    (a Finish is rebuilding) disables every row.
  - `state.note` - the last action's outcome or failure, shown under the
    list (an `aria-live` region).
  - `state.question` - a move waiting for its answer: the text with two
    buttons, `object-question-yes` ("Change station") and
    `object-question-no` ("Keep its station"); hidden when absent. Drawn
    in an `aria-live` line that persists across redraws.
  - `state.undo` - the last delete can still be undone (M4 review #5): the
    model's `undo` puts an **Undo** button on the note's line, on the page
    and in AR, and keeps the list shown though the delete emptied it.
- `ObjectRowModel` - `title` (`object-describe.ts` `objectTitle`: a pin's text, a photo's caption or "Photo"),
  `detail` ("Pin · in the zip · 4 m from the code"), `selected`, `busy`,
  `canEditText` (pins only), `canMove` (every item whose drawing follows its pose, in AR only),
  `canDeselect` (the selected row in AR: Close), `enabled`.
- `movesWithPose(object): boolean` - a new pose shows: the world shows the
  item (its placement row is `posed`), and not where its viewpoint says (the
  row is `linedUp` and the item has a viewpoint); `object-editing.ts` asks
  it too.
- `SELECT_HINT` - the AR hint while nothing is selected ("Tap an item to
  select it.": every kind is drawn and pickable in AR).
- `createObjectListView(container, doc): ObjectListView` - the DOM view over
  `#object-list`: `bind(handlers)` once, `render(model)` any time.
- `ObjectListHandlers` - `editText(id, text)`, `move(id)`, `remove(id)`,
  `undo()`, `deselect()` (the row's Close), `answer(yes)` (the question).
- `ObjectRowModel.compact` - in AR: the row is drawn as ONE line of text
  (title and distance - `detail` holds only the distance in AR) over ONE
  line of buttons with short labels: Edit, Move, Delete, Close (accessible
  names "Edit text", "Move to the reticle", "Delete", "Close this object's
  actions"; test ids
  `object-edit`, `object-move`, `object-delete`, `object-close` - "Close",
  not "Done": the AR button's Done leaves AR, polish round M3).
- **No Previous / Next** (polish round M3, the owner's Q-HUD, B2): an
  object is selected by a tap on it, and left by Close or a tap on empty
  scene. Until 2026-10-13 a chooser stepped through every object (M4
  review #4) so that a far, occluded or overlapping one could still be
  reached; without it such an object is reached by walking closer.

## Invariants & assumptions

- **On the page every object is listed exactly once; in AR at most the
  selected one** (property test). The AR overlay IS the screen and cannot
  be scrolled: an "All objects" disclosure, even collapsed, laid its
  buttons out below the first screen of a 360x640 phone
  (`ar-layout.spec.js`), so AR shows only what a tap selected and the page
  lists everything.
- **Move is offered only where it can work**: in AR, for every item
  whose drawing follows its pose (`movesWithPose`), whatever its kind. A card
  stands nowhere, and a picture seen from its viewpoint is drawn where the
  viewpoint says: a Move of either would say "Moved" and show nothing. The page has no ring, so its hint says
  where moving happens instead of offering a button that can only fail.
- **The selected state is ONE line of buttons in AR** (2026-10-01): the
  labels are short and the row's text is one line, so every control fits
  the first screen of a 360x640 phone with the code's re-measure offered
  (`ar-layout.spec.js` covers the selected state). The compact row's
  buttons use tighter padding (`.object-row-compact`, the tap minimum
  kept). Since polish round M3 the line is Edit / Move / Delete / Close.
- **Edit text is for pins only**: a photo's optional caption is shown
  nowhere in the viewer, so editing it would change nothing a visitor sees.
- **The view redraws only when the model changed** (JSON key), and the
  creator setup's model inputs change on explicit events only (a tap, a
  session start or end, a Finish) - never per store dispatch, because a
  redraw while the creator types would close the phone keyboard. An open
  editor keeps its typed text across a redraw anyway, and closes when its
  row disappears or is locked.
- The heading, hint and note elements persist across redraws: a live
  region that is replaced announces nothing. The Undo button sits on the
  note's line but outside the live region, so the outcome is announced
  rather than the button; the line adds no row over the camera.
- The distance needs the core's geodesy, which is licence-gated: the page
  constructs its store before any render (tests do the same).

## Examples

```ts
const view = createObjectListView(element("object-list"), document);
view.bind({ editText, move, remove, undo, step });
view.render(
  objectListModel({
    entries,
    codes,
    inAr: false,
    selectedId: null,
    busy: new Map(),
    locked: false,
    note: "",
  }),
);
```

## Tests

- `object-list.test.ts` - no chooser (tap-to-select only), Close on the selected AR row, the page list and the AR selection, the words per row, the
  nearest code, hidden when empty, busy and locked rows, and a property
  that the page lists every object once and AR at most the selected one.
- The DOM view: `playwright-tests/object-editing.spec.js` (edit, delete,
  move, the selected row, the overlay-tap guard).
