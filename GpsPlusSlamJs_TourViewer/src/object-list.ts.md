# object-list.ts

## Purpose

The creator's list of the tour's objects. On the page: every object the
tour will carry - the hosted zip's and this device's - with **Edit text**
and **Delete**. In AR: the card of the item a tap selected, with one main
action, **Edit**. A pure model half and a DOM half.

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
  - `state.undo` - the name of the item an undo of the last delete brings
    back, null while there is none: the model's `undo` puts an
    **Undo delete: "Gate"** button on the note's line and keeps the list shown
    though the delete emptied it. It names its item, because the note beside it
    can be the failed backup of an older change, another delete's included. A
    long name wraps inside the row (`index.html`).
  - `state.opening` - in AR: "Edit" was pressed and the sheet's code is on
    its way. The card's main action then reads "Opening…" and is off.
- `ObjectRowModel` - `title` (`object-describe.ts` `objectTitle`: a pin's
  text, a photo's caption or "Photo"), `detail` ("Pin · in the zip · 4 m
  from the code"; in AR only the distance), `selected`, `busy`, `enabled`,
  and which actions it has:
  - `main` - in AR the card's one main action, `{ label, enabled }`; null
    on the page.
  - `canEditText` - on the page, pins only.
  - `canMove` - in AR, every item whose drawing follows its pose.
- `SELECT_HINT` - the AR hint while nothing is selected ("Tap an item to
  select it.": every kind is drawn and pickable in AR).
- `createObjectListView(container, doc)` - the DOM view over
  `#object-list`, an `ObjectListView`: `bind(handlers)` once,
  `render(model)` any time. Its `note` is the live region with the last
  outcome, always the same element: the open editing sheet holds it
  meanwhile (`ar-edit/ar-sheet.ts`).
- `ObjectListHandlers` - `edit()` (the card's "Edit": open the sheet),
  `editText(id, text)`, `move(id)`, `remove(id)`, `undo()`, `deselect()`
  (the card's X), `answer(yes)` (the question).
- **The card** (`li.object-card`), with its test ids:
  - `object-title`, and under it `object-detail` or, while an action runs,
    `object-busy` in its place, so the card keeps its size;
  - `object-edit` - "Edit" or "Opening…";
  - `object-more` - "More", with `aria-expanded`; it opens a short menu
    with `object-move` ("Move to the ring", only with `canMove`) and
    `object-delete`. The menu closes on a choice, on a second press, and
    when the item goes, becomes busy or is locked;
  - `object-close` - X, named "Close".

## Invariants & assumptions

- **On the page every object is listed exactly once; in AR at most the
  selected one** (property test). The AR overlay IS the screen and cannot
  be scrolled: an "All objects" disclosure, even collapsed, laid its
  buttons out below the first screen of a 360x640 phone
  (`ar-layout.spec.js`), so AR shows only what a tap selected and the page
  lists everything.
- **Move is offered only where it can work**: in AR, for every item
  whose drawing follows its pose (`movesWithPose`,
  `placement/placement-rows.ts`), whatever its kind. A card stands nowhere,
  and a picture seen from its viewpoint is drawn where the viewpoint says: a
  Move of either would say "Moved" and show nothing. The page has no ring,
  so its hint says where moving happens instead of offering a button that
  can only fail.
- **The card has exactly one main action**, for every kind and every state
  (busy, locked, asking, opening). Everything else is behind "More", so
  there is never a row of equal buttons to read over the camera.
- **X always works**, also while the item is busy: it only lets the
  selection go.
- **An item is selected only by a tap on it.** A far or hidden one is
  reached by walking closer.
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
view.bind({ edit, editText, move, remove, undo, deselect, answer });
view.render(
  objectListModel({
    entries,
    codes,
    inAr: false,
    selectedId: null,
    busy: new Map(),
    locked: false,
    note: "",
    undo: false,
    opening: false,
  }),
);
```

## Tests

- `object-list.test.ts` - the model: the page list and the AR selection, the
  words per row, the nearest code, hidden when empty, busy and locked rows,
  one main action for every kind and state, and a property that the page
  lists every object once and AR at most the selected one.
- `object-list-view.test.ts` - the drawn list: the card, its menu and what
  closes it, "Opening…", the busy line, the page's inline editor.
- `placement/list-rows.contract.test.ts` - a document of every kind and view
  gets a row for each item.
- In a browser: `playwright-tests/object-editing.spec.js` (edit, delete,
  move, the card, the overlay-tap guard) and `ar-layout.spec.js` (it fits).
