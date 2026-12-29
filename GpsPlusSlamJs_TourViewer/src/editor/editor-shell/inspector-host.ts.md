# inspector-host.ts

## Purpose

Runs the inspector for whatever page hands it what it needs: draws it from
the store, commits its typed fields, keeps and marks the texts the tour did
not take, wires its sliders and answers its buttons. The desktop's shell
(`editor-shell.ts`) uses it and adds the docks, the tree and the 3D view; the
sheet in AR (`../../ar-edit/ar-sheet.ts`) uses it with fewer inputs.

## Public API

- `createInspectorHost(deps)` -> `InspectorHost`, made once per page. It
  listens on `deps.inspector.root`; nothing is drawn before the first
  `drawFromStore`.

### What a page gives (`InspectorHostDeps`)

- Every page:
  - `store` - `getState()` with `tourDocument` and the `editorView`'s
    `selected`, and `draftGate.holding()`. `unlockedStations`, `modelFocus`,
    `modelPick`, `pointPick` and `foldedDocks` of the view may be missing;
  - `inspector` - its root, head and body;
  - `panels` - the kinds' own parts, made by the page (`createKindPanels`,
    in AR `createArPanels`);
  - `pictures`, `select(id)`, `say(text)`;
  - `changed()` - the inspector's own state changed: draw again;
  - `edits` - at least `station`, `text`, `block`, `model` and `scene`;
  - `fallback(press)` - every button (`data-act`) the host does not answer,
    with the button, the selection it answers for and whether it stands in a
    story's open card. It also gets the presses on what is no command: a
    slider (it acts by its drag) and a chip that is pressed already;
  - `fileNameOf`, where files have names of their own (none: a file is named
    by its entry).
- **All of the following, or `shown(model)`** (one left out without `shown`
  does not compile). `shown` gives the part of a selection's model the page
  shows, null for nothing (`../../ar-edit/ar-inspector-model.ts`), so that no
  control is drawn for what it cannot write:
  - `edits.groundItems`, `.storyTitle`, `.storyAdvance`, `.storyStep`,
    `.pictureViewpoint`, and `turn(selection, deg)`;
  - `codes`, `origin` (none: the tour's centre), `groundAt`,
    `previewRadius` (none: only the number follows the drag);
  - `openCardIds`, `drillsNow` - a story's cards;
  - `waiting()` - the command shown in progress;
  - `selectionLeft()` - another selection was made; called before the typing
    is committed.

### What a page calls (`InspectorHost`)

- `inspectorModel(view)` - what is shown for the view's selection, through
  `shown`; null for none (no tour is built for it).
- `drawFromStore(model)` - draws it; a draw that changes nothing is skipped.
- `unfolded()` - which parts are unfolded, as one value that changes with
  them, for a page that skips its own draws.
- `followStore()` - on each change of the store, before the draw: the kept
  texts follow their rows, and another selection commits what is typed.
- `startInspector()`, `stopInspector()`, `emptyInspector()` - it comes into
  use; it goes out of use (drags cut off, typing written); nothing is shown.
- `flushTyping()` - writes the typing not yet in the tour.
- `isTyping()` - a field has the focus and its text differs from the tour's.
- `holdsText()` - a text stands in a field, shown or kept, that the tour does
  not hold, one being typed included. A page asks before it is left on this.

### The buttons it answers

- The selected item's kind's panel first (`panels.act`), then `close`, `back`
  and `nav:<selection>` where there is a level to go to (the list above the
  stations is the page's: `fallback`), `position`, `contents`,
  `image:<asset>`, a story character's chips, how a story's block moves on,
  and a step's answers. A step's jump picker is answered on its `change`.
- Delete, the crumb's whole tour, the fold and Back to the list go to the
  page. The last three belong to docks: a page with `shown` has none, so
  they are not drawn there, and its details are never drawn folded.

## Invariants & assumptions

- **It knows no page:** no import of `editor3d/`, a dock's module, the editor
  kit or `editor-shell.ts`, not for a type either; and none of them is loaded
  by what it imports.
- **The store holds the app's state.** Kept here is only what is about the
  fields: the texts not taken (`kept`), the last refused one, the selection
  the typing is for, which parts are unfolded.
- **Every way up leads to something:** a page with `shown` may show nothing
  for a level (a plain folder in AR). Back and the crumb leave such a level
  out and go to the next one above it; with none left, neither is drawn.
- **No kind of edit is forgotten:** `send` switches over every kind of
  `InspectorEdit` with a `never` default. A kind whose command the page did
  not give is said ("it cannot be changed on this page") and its text kept as
  a refused one is.
- **A typed field commits on leaving it** (blur) **and, a line, on
  Enter** (in the description's text area Enter starts a new line), only
  when its text differs from the tour's (`defaultValue`): one edit, one
  undo step per field. The field is set back to the tour's value before
  the edit is written, so the redraw shows what the tour now holds (a
  value that is no number is said, and the tour's value stays). A text
  or a number the page refuses (over the format's cap, or to be chosen
  first; every command here returns `TypedEditOutcome`, `"refused"`, and
  `turn` false) is said by the
  page and put back in the field, so the typing is kept to be shortened.
  The same text in the same field of the same selection is not sent again
  until it or the tour changes, or Escape gives it up (the host remembers
  the last refusal, so a draw in between does not forget it): Enter and
  then leaving the field say the refusal once.
- **A text that is not in the tour says so:** a field that shows a refused
  text carries "Not saved" (`markNotSaved`), the words of the long
  text's writer, until the text is entered, typed back or given up.
  `holdsText()` is true while such a text exists, shown or kept for an item
  that is not selected, the writer's included, or while a field is typed in;
  not for one whose item is gone, nor for a text whose value in the tour is
  another one by now (put right in the AR page's list, taken back by an Undo):
  the next draw gives that up;
  the page asks before leaving then. `isTyping()` stays "typed in now": it
  holds the autosave, which must not wait for a text no save can take.
- **A refused pick goes back:** nothing is drawn again after a refusal, so
  a choice's jump picker and a quiz's right-answer radio, which keep what
  was picked, are put back to the tour's value.
- **A refused text stays through the next draws** of the same selection and
  field (an autosave's status, a look at another item), until it is
  entered, Escape takes it off or the tour's value there changes. A text
  typed just before the draft question came up stays through its answer,
  whatever that changes there. A text typed for a
  model's note or section goes with that note or section
  (`kept-rows.ts`), whatever its place in the list is by then, also over
  edits made while the view was closed; when it is gone, that is said and
  the text is given up, never shown in another row. A refusal when the
  field is left lets the focus go where it was going. When the field was
  left for another selection, the text is only kept, and not put into the
  field that the next item's draw takes over. Escape in a changed field puts the tour's value back and goes
  no further (the page's Escape would deselect). Text still typed when
  the selection changes, the page saves or the view hides is committed to
  the selection it was typed for: in a story's open card that is the card's
  step (`cardOf`), not the story, which has no such field. A text whose
  field the tour does not have (`inspectorEdit`'s `nowhere`) is said and kept
  like a refused one, never taken for a written one.
- **A draw is not "leaving" a field.** Chromium fires `focusout` on a
  focused field a draw takes out of the page, synchronously, in the
  middle of the draw; the focusout handler commits only while no draw
  runs (`inspectorDrawing`), and the draw carries the typed text and the
  focus over to the field drawn again. Without that, a draw while typing
  (the readout's tick as the ground loads, a change made elsewhere)
  committed the half-typed text as its own undo step and, through the
  store change, drew the inspector again inside the draw and left it
  stale.
- **Leaving a field keeps the focus moving.** The commit draws the
  inspector at once, inside the `focusout`, which takes the control the
  focus is moving to (`relatedTarget`) out of the page too, and Chromium
  then drops the focus to the page: Tab lost the creator's place, and the
  next plain key was the page's (T toggled the top view). The handler
  finds that control by its name before the commit (`controlName`) and
  focuses the one drawn again under it after (`focusControl`).
- **A press that leaves a field still counts.** The button going down takes
  the focus from the field, so the commit draws the inspector before the
  button comes up; the browser sends a click only when both ends meet the
  same element, so the first tap on the X (or any other control) after typing
  did nothing. The host remembers the control's name and the selection when
  the press begins and, where no click can come, presses the control drawn
  under that name (`pressControl`). A press moved more than 10 px, or one
  whose selection changed on the way, does nothing. Controls named by
  `data-act` only: a field needs the focus alone, which it gets as above.
- **A typed height is the item's altitude alone** (`groundItems` with one
  item, `byHand`): its place and turn stay bit for bit, so a height never moves an
  item sideways (a pose through the station's frame and back would, by
  its float32 rounding).

## Examples

```ts
const host = createInspectorHost({
  store,
  inspector: { root, head, body },
  panels: createArPanels({ document, commands, loadPicture, say, changed }),
  pictures,
  select,
  say,
  changed: draw,
  edits: commands,
  shown: arInspectorModel,
  fallback: ({ act, selected }) => {
    if (act === "nav:") select(null); // the crumb's whole tour
    if (act === "delete" && selected !== null) remove(selected);
  },
});
host.startInspector();
store.subscribe(() => {
  host.followStore();
  draw(); // host.drawFromStore(host.inspectorModel(view()))
});
```

## Tests

- `inspector-host.test.ts` - over AR's inputs and over the desktop's: one
  write for Enter and the blur after it, a refused text kept, marked and sent
  again only once changed, typing committed to the selection before, a text
  not in the tour counted until it is written or given up, a press that
  begins while a text is typed carried out once, and not after it was moved
  away or the selection changed, an unknown button
  given to the page. A page without `shown` can leave out no input but
  `fileNameOf` (held by the tests' type check). In AR, no field without a
  command, and a text without one said and kept; the way up from a picture in
  plain folders, no fold and no way back to a list, and every drawn button
  answered or given to the page. The typed fields' further rules (a
  draw while typing, where the focus goes, Escape, several lines). What the
  module loads.
- `editor-shell.test.ts`, `editor-shell-kept-texts.test.ts` - the same host
  inside the desktop's shell, the latter with a real session and the real
  edit gate.
- In a browser: `playwright-tests/editor3d-inspector.spec.js`.
