# draft-dialog.ts

## Purpose

The desktop editor's question about an older unsaved draft, as a dialog over
the editor (`edit.html`, `#draft-modal`). It shows a `DraftOfferView` and
passes the answers on; what they do is `draft-offer.ts`'s.

## Public API

- `wireDraftDialog(dom): DraftDialog` - wires the three answers and the
  reload once.
- `DraftDialog`:
  - `render(view, answers)` - shows the question, or hides it for `null`.
    `answers` is read at the press.
  - `isOpen()`, `escape()` - for the page's Escape order
    (`editor-modals.ts`): Escape is "Just look", and nothing while "Delete
    it" runs or only the reload is left.
- `DraftDialogDom` - the dialog's elements.

## Invariants & assumptions

- It uses the hold of the page's other backdrop dialogs (`holdOutside`): the
  rest of the page is inert while it shows. Restore, the prominent answer,
  has the focus when it opens, and the focus goes back to where it was when
  it closes.
- "Delete it" follows the rule for async controls: while it runs every answer
  is off, its label is `DRAFT_DELETING` and the focus is on the box. When it
  fails, the reason stands in the dialog (`role="alert"`), the answers are on
  again and the button has the focus.
- After a Restore that broke off (`reloadOnly`) the question, the answers and
  the text explaining them are hidden, the reason stands in the dialog and the one
  button is "Reload the page", with the focus. Pressed it is off and reads
  "Reloading...", since the page may first wait for a save that runs. It is
  offered again when `reload()` ends: a save that still runs lets the browser
  ask, and the creator may stay. The
  box's `aria-describedby` names the reason instead: a hidden description
  is read out all the same.
- A native `<dialog>` lies over it. The characters panel therefore asks
  before it opens, not at its first edit.

## Examples

```ts
const dialog = wireDraftDialog(dom);
dialog.render(
  { text, deleting: false, failed: null, reloadOnly: false },
  () => answers,
);
```

## Tests

`draft-dialog.test.ts` (jsdom): each button's answer, the focus on opening,
while deleting, after a failure and on closing, the rest of the page inert,
Escape, and each part of the dialog after a Restore that broke off, the
reload offered again included.
