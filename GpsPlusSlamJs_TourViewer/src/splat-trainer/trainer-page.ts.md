# trainer-page.ts

## Purpose

The splat trainer page's view: one recording gives one splat. The walk is
trained in pieces, and no piece has a result of its own here. Its
look and words are those of the prototype
`public/prototypes/splat-one-walk-one-splat/`. It renders from the store and
dispatches what the person does; the only thing it keeps itself is which
dialog is open.

## Public API

- `mountSplatTrainerPage(root, controller, env) -> { dispose }`
  - `controller`: `PageController` - the store (`getState`, `dispatch`,
    `subscribe`), the side tables with pictures and splats, `chooseRecording`,
    `save`; `createTrainerPageStore` provides it.
  - `env`: `{ win, handheld, decode?, viewer?, log? }`. `handheld`: nothing can
    be dropped here. `decode(blob)` turns a sharp copy back into a picture for
    the closer look; without it the small picture stands there.
    `viewer(stretch, version?)` is the address of the viewer page
    (`src/splat-viewer/`) for the whole walk; without it (a practice run, a
    browser without a channel between tabs) "Look at it" opens the closer look
    instead. "Copy log" copies `log.copyText()` as it is at the tap and
    stays hidden while that is null, except while a recording is read. A
    refused device offers its own facts (`copyText(true)`). With a
    log the save dialog also says that the file holds it and describes the
    device.

The words of a refusal are in `refusal-words.ts`.

## States it shows

- **Start and reading:** choose or drop, with a link to the Recorder app; a
  busy button and a determinate bar from the first frame after the pick.
- **The recording was read:** the length and the photos, photos left out, the
  walked line, the built-in graphics warning.
- **Training:** the newest look of the piece in training (until it has one, the
  best finished piece's), what is done now, the line filling, one progress bar
  and one time left over all pieces.
- **Done:** the best piece's picture, one verdict with its reasons when it is not
  good, where the walk is softer, the missing part with its button, "Look at
  it", "Make it sharper" with its minutes, and Save in the bar.
- **Not good enough:** "Train again with more time", which asks first, or "Save
  anyway".
- **A sharper version is made:** the first one can be looked at and saved
  meanwhile; then "Compare and choose", one choice for the whole walk.
- **Stopped**, and **no splat at all:** a card that says what is kept or why
  there is none, with the way on.
- The refusals: no WebGPU, no graphics adapter with the probe's reason, a
  recording without depth by the reader's `no-depth` code, any other recording
  that cannot be used. None names a kind of device.

## Invariants

- **One main button.** To look, once; then to save. Before both comes a choice
  between two versions, or another try for a walk that is not good enough.
  "Look at it" and Save stay visible all along.
- **The stop dialog is live and bound.** Stop dispatches `stopConfirmed` with
  the id the dialog was opened for, and a piece that ends under the open dialog
  holds the next start.
- **A dialog holds its sharp pictures only while it is open:** they are closed
  with it, and a decode that lands later is closed at once.
- **Dialogs keep the keyboard in and give it back:** the page behind is
  `inert`, and the focus returns to where it was or to the main action. A
  change that hides the focused button moves the focus the same way.
- **A running save cannot be closed or restarted.** A failed one says what
  became of the picked file (`save.left`).
- "Check again" reads "Checking...", disabled and `aria-busy`, while the probe
  runs.
- A new state begins at the top of the page, where the picture is.
- All dynamic text goes in through `textContent` or `escapeHtml`; the sentences
  are in `walk-texts.ts`.
- The save click asks for the save dialog before any await (browsers require
  the click's user activation).

## Tests

`trainer-page.test.ts` checks visibility and clipboard order before and during a run.

`trainer-page.test.ts` and `sharper-page.test.ts` (jsdom), and
`playwright-tests/splat-trainer.spec.js` in a browser, including the layout of
every state on phones. `trainer-page-css.test.ts` holds the stylesheet to its
scope.
