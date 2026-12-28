# ar-sheet.ts

## Purpose

The sheet about the item or the station selected in AR. It is the desktop's inspector
(`editor/editor-shell/inspector-host.ts`) in an element over the scene, with
the panels, the model and the write commands of this folder. "Edit" on the
item's card opens it, its X leads back to the card. A station's opens from the
line that names it, or from its item's sheet by the crumb; a station has no
card, so its X leads back to the scene.

## Public API

- `createArSheet(host)` - adds the sheet to `host.root`, closed, and its
  styles to the document. Returns an `ArSheet`:
  - `follow()` - call it whenever the page's store changed. Opens, closes
    and draws the sheet as the store says; draws only when the tour or the
    selection changed.
  - `holdsText()` - whether a typed text that a rule refused is kept for
    an item of the open tour, the sheet open or not.

`ArSheetHost` and `ArSheet` are types of `../ar-gesture-host.ts`.

Error modes: a refused edit is said through `host.say` and marked at its
field, with the typed text kept (`editor/editor-shell/kept-rows.ts`). A
button AR has no answer for says "This cannot be changed in AR.".

## Invariants & assumptions

- **The store holds the state** (`../creator-selection-slice.ts`): whether
  the sheet is open, and for what. A press on X or a drag down
  dispatches `sheetClosed`; nothing here closes it by itself. Only its
  height is kept here: how a finger dragged an element.
- **Nothing typed is lost.** Closing and changing to another item first
  write the field in use to the item it was typed for. Text that a rule
  refuses stays in its field, for that item and that tour.
- **One place for every press.** What the inspector and its panels do not
  carry out comes to `answer`, a switch over every `ArAnswer` that does not
  compile with one missing. Delete is the page's own (`host.remove`), with
  its Undo.
- **One outcome line and one Undo.** The page's own two elements stand at
  the sheet's foot while it is open and go back to their places after.
- **What is shown** is `ar-inspector-model.ts`'s: of a station its name,
  description and radius alone. What it holds is listed nowhere in AR, and it
  is not deleted there.
- **A radius being tried** goes into the store (`radiusPreviewed`) while the
  slider moves, for the ring on the ground, and leaves it when the drag ends,
  however it ends.
- A touch on the sheet cancels `beforexrselect`: in AR a tap on the page is
  also a select, which would pick the item behind the sheet.
- `aria-label` names the sheet; it is no dialog, the scene behind it stays
  in use.

### Its height

`ar-sheet-size.ts` has the numbers. A drag sets `--ar-sheet-share`, a share
of what a keyboard leaves in sight, and never more than the upper limit,
also while the finger is down. A drag the browser takes away
(`pointercancel`) leaves the sheet as it was. Closing it ends the drag: AR
can end under the finger, and that touch may never report its end. It opens
at the same height each time.

`ar-sheet.css` raises a low sheet while a text is typed in it, and folds its
head away when a keyboard leaves it little room, on a phone held sideways its
foot as well; `keepInSight` then brings the field back into view.

## Examples

```ts
const sheet = createArSheet({
  ctx,
  root: arRoot,
  outcome: [note, undo] /* … */,
});
store.dispatch(creatorSelectionActions.selected({ id }));
store.dispatch(creatorSelectionActions.sheetOpening());
store.dispatch(creatorSelectionActions.sheetOpened());
sheet.follow(); // open
```

## Tests

- `ar-sheet.test.ts` (jsdom): opening and closing, the outcome's line, each
  control of each kind in each view it can be switched to, a refused text
  over a redraw, another item, a closed sheet and another tour, the open
  question about earlier work, and the grip; a station's three fields and
  nothing else, the way up to it from its item, its edits and their Undo, the
  radius tried, and its edits refused.
- `playwright-tests/ar-layout.spec.js`: its size and its controls on a
  phone's screens, with and without a keyboard.
- `playwright-tests/object-editing.spec.js`: an edit from the scene to the
  written tour; `creator-stations.spec.js` the same for a station.
