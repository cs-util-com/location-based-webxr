# live-page.ts

## Purpose

What lies over the view: the start page, then one round control with a ring of
progress and a card of words above it.

## Public API

- `mountLivePage(root, deps) -> { view, glide, overlay, dispose }`. `overlay` is
  the root of the AR countdown.

- `viewer()` is the state of a saved splat, `onTrouble(does)` hears "Show it again" and "Reload the
  page"; `cover`, `edges` and `over` are those of `saved-view.ts`.

## Invariants & assumptions

- The line of the walk (`walk-line.ts`) is there while a walk with a line is in view,
  and while a run is held or over with something finished; never while it calculates.

- While a saved splat is open (`open: "saved"`) the page shows the viewer's state and nothing of
  the run: `data-phase` is then the viewer's (`opening`, `view`, `trouble`).

- It uses the viewer's style sheet, so the root is `#viewer-root` with
  `data-phase` `empty` or `view`.
- What the control offers comes from `live-control.ts`, the words from `live-words.ts`;
  taps go to the callbacks, the state comes back from the store.
- The card fades 9 s after its words changed, only while it trains with nobody turning
  the view. It comes back with new words, for 6 s after a tap on the picture (a finger
  that moved less than 10 px), and when the page becomes visible again.
- A walk of several pieces is asked about on the same card and control: "Make all" and "Only
  the first" (`onChoose`).
- "Save now" stands quietly in the card while the run is held and a piece is finished, but not while a scan opens in its place, nor
  while a chosen file is looked into.
- The second button takes no tap in the first 600 ms after its action changed, also where
  it was there before with another one: "Good enough" comes where "Pause" was, and a
  double tap would end the run for good.
- After a tap on a run that came back neither button takes another for as long: "Go on"
  would become "Pause", and "Good enough" "Save", under the same finger.
- "Open another zip file" stands quietly in the card while `canReplace`.
- **"Make it sharper, about N minutes"** stands quietly in the card while `canSharpen`
  (`onSharpen`), "at least" where the first run was ended by hand. It takes no tap in the first 600 ms after it came.
- **The switch "First / Sharper"** stands there while `canSwitch` (`onSwitch`): a group of two
  buttons, that of the shown splat pressed (`aria-pressed`). A tap on the pressed one does nothing.
- **"Hide measurements" / "Show measurements"** (`onLines`) stands there while what is shown has
  measured lines (`hasLines`), for a run and for a saved splat, whose card is otherwise only there with
  something to say. It fades with the card; its coming and a tap on it bring the card back.
- The main button takes no tap for as long after it became a file's (SPZ or PLY), "Go on",
  "Good enough" or "Make all", or stopped being one: a file would leave, or a save start, by the second half of a tap.
  So it is with "Save" where "Pause" was: a run ends by itself, also under a thumb on its way.
- A tap on the picture, or Escape, closes the export's choice.
- `onExportFiles` makes the files and says their sizes, `onExport(kind)` hands one over; the
  page puts what they answer into the store.
- **The start page has one main way,** by what the device can do (`scans`):
  - it has AR: "Start scanning", a link to the recorder as a scan for a splat in the same tab. The
    button for a file is the quiet way, "I have a recording or a splat".
  - it has none: "Open a zip file", with where a scan is possible, what a recording is, and that a
    long walk becomes several splats in one file.
  - not known yet, or still looking for a splat of an earlier visit: only the quiet way, so that no main button changes under the finger.
  - after a refusal: "Open a zip file".
- **A scan of this phone that waits** takes the start page's words and its main button
  (`scan-words.ts`); a scan anew and a file are quiet ways then. Its two buttons take no tap in the
  first 600 ms after they came or changed.
- Beside a run that is there the scan is told of in the card. "Start the new scan" is the round
  button once the splat is saved; before, and after a save that is unproven, a quiet way in the card
  says that it lets the splat go. That one takes no tap in its first 600 ms either.
- `scan()` is the state of that scan, `onScan(does)` hears the taps, `clock()` is the time of day.
- One button opens a recording and a saved splat.
- A run of an earlier visit comes first: "Scan something new" is only a quiet link in its card,
  while `canReplace` and where the device can scan.
- "Back to start" is quiet in the top left corner: to the first photo of a run, out of a saved
  splat to the start page or the run behind it. "Copy log" (the viewer's) in the top
  right one, in every state.
- With `beside=ar` the results stand in the card once the test has run. An unsupported
  device gets a sentence before file selection.

## Tests

`live-page.test.ts` (the start page, the control in each state, the double tap, the card, saving, exporting);
the switch for the measured lines in `live-opening.test.ts`; the rest in the browser run.
