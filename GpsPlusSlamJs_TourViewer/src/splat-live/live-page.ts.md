# live-page.ts

## Purpose

What lies over the view: the start page, then one round control with a ring of
progress and a card of words above it.

## Public API

- `mountLivePage(root, deps) -> { view, stick, glide, overlay, dispose }`. `overlay` is
  the root of the AR countdown.

## Invariants & assumptions

- It uses the viewer's style sheet, so the root is `#viewer-root` with
  `data-phase` `empty` or `view`.
- What the control offers comes from `live-control.ts`, the words from `live-words.ts`;
  taps go to the callbacks, the state comes back from the store.
- The card fades 9 s after its words changed, only while it trains with nobody turning
  the view. It comes back with new words, for 6 s after a tap on the picture (a finger
  that moved less than 10 px), and when the page becomes visible again.
- A walk of several pieces is asked about on the same card and control: "Make all" and "Only
  the first" (`onChoose`).
- "Save now" stands quietly in the card while the run is held and a piece is finished.
- The second button takes no tap in the first 600 ms after its action changed, also where
  it was there before with another one: "Good enough" comes where "Pause" was, and a
  double tap would end the run for good.
- After a tap on a run that came back neither button takes another for as long: "Go on"
  would become "Pause", and "Good enough" "Save", under the same finger.
- "Open another recording" stands quietly in the card while `canReplace`.
- The main button takes no tap for as long after it became a file's (SPZ or PLY), "Go on",
  "Good enough" or "Make all", or stopped being one: a file would leave, or a save start, by the second half of a tap.
- A tap on the picture, or Escape, closes the export's choice.
- `onExportFiles` makes the files and says their sizes, `onExport(kind)` hands one over; the
  page puts what they answer into the store.
- The start page says what goes in (with a link to the Recorder), what comes out and how
  long it takes, and that a long walk becomes several splats in one file, with the one link
  to the older page. A refusal takes that sentence away: the older page would refuse too.
  So does a chosen recording: a tap on the link would throw the reading away.
- The link to the viewer is on the start page until a recording is chosen, and in the card
  once a save is done, there in another tab: leaving this one loses the splat.
- "Back to start" is quiet in the top left corner, "Copy log" (the viewer's) in the top
  right one, in every state.
- With `beside=ar` the results stand in the card once the test has run. An unsupported
  device gets a sentence before file selection.

## Tests

`live-page.test.ts` (the start page, the control in each state, the double tap, the card, saving, exporting);
the rest in the browser run.
