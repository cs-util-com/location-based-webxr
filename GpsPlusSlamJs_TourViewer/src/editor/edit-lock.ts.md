# edit-lock.ts

## Purpose

The entrances to a change on the desktop while an older unsaved draft is
undecided: each asks the store's gate (`DraftEditGate.mayEdit`) before
anything is typed, dragged, read or run. The gate shows the question when it
says no. The store refuses such an edit too, but only at its dispatch, when a
file is already in the draft and a job has already run.

## Public API

- `askFirst(mayEdit, commands, held)` - `commands` with each one that `held`
  gives an answer for held back while `mayEdit()` is false: it does not run
  and answers that.
- `HeldAnswers<T>` - the table: for every member of `T` either `PASSES` or
  the answer. A member added to `T` does not compile until it is named.
  The tables are in `edit-entrances.ts` (the page's commands) and
  `editor-session.ts` (the session, the assets, the model imports).
- `PASSES` - a command that changes nothing in the tour.
- `guardPageControls(root, gate)` - the page's own controls, by listeners on
  `root` in the capture phase. The event goes no further when it asks.
  Returns the end of it.
  - A text field is made read-only when it is entered, and a key that would
    change it asks (moving, selecting, copying and leaving do not); a tap
    asks at once, since no key follows on a touch screen.
  - A checkbox, a radio, a list, a slider, a colour, a file picker and a
    dragging grip ask at the press.
  - A dropped file asks, and a text dropped into a field.
- `LOOK_ONLY_ATTR` (`data-look-only`, in `look-only.ts`) - on an element
  whose controls change no tour: the search, the debug data, the start card, Share and publish, a
  video preview's slider. Everything else is held, so a field added later is
  held without being named.

## Invariants & assumptions

- A field the page made read-only itself stays so after the answer.
- Buttons are not held here: many only look (zoom, tabs, folds). Their
  commands are, by the tables.

## Examples

```ts
const edits = askFirst(mayEdit, commands, HELD_EDITS);
const stop = guardPageControls(document, store.draftGate);
```

## Tests

- `edit-lock.test.ts` (jsdom): `askFirst`, and each kind of control.
- `edit-entrances.test.ts`: the tables, the marked parts, and where the
  document's edits are dispatched.
