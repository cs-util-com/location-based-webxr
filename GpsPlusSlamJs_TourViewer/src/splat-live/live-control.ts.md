# live-control.ts

## Purpose

What the live page's one round control offers in each state.

## Public API

- `controlOf(state, nextScan?, opens?) -> Control | null` - `main` (the one main action, or null), `second`
  (the quieter one, for which the control opens) and `wait` (words in place of a
  button). `nextScan`: a scan of this phone may follow now (`startsScan`), `opens`: one is on its way. Null hides the control. Never throws.

Example: `controlOf(state)?.main?.does === "pause"` while it trains.

## Invariants & assumptions

- Nothing is offered while a chosen file is looked into: it may take the run's place.
- While a scan opens (`opens`) beside a run that came back or is over, the button is busy and says
  "One moment", whether that run is saved or let go: going on or saving would keep the run, and the
  scan would be dropped.
- At most one main action. Asking: Make all, and Only the first with its minutes beside it.
  Came back: Go on, and Good enough beside it; the other way
  round once it stopped twice in a row; Good enough alone where the card is refused.
  Lining up: none, "first look" with its minutes. Training:
  Pause with the minutes left. Paused: Continue, and Good enough beside it.
  Finishing: none. Over: Save, then Saving, then Save again, because the browser does
  not say whether the file arrived; where the chosen file could not be written that is the filled
  main action. "Export splat" is beside it. With `nextScan` "Start the new
  scan" takes the place of Save again.
- The export opened: a moment's wait, then SPZ (main) and PLY with their real sizes, or
  the PLY alone where no SPZ could be made, then Exporting, then Save again as before. Nothing to save: no control.
- **With two splats** Save and Export name the one in the picture, which is the one they take:
  "sharper" or "first" under Save (one word, more does not fit into the circle), the whole of it for
  a screen reader. A longer run that came back has "First splat" beside Go on, the other way round
  once it stopped twice, and alone without a card. "Make it sharper" and the switch are quiet
  buttons of the card (`live-page.ts`).
- With `beside=ar`, until the test has run: Start AR, and Pause beside it.
- **Several pieces:** the minutes are those of the whole walk, also while photos are lined up.
  The note of Good enough says which splat comes then. Between two there is none to end; where
  going on stopped twice there, Save now is the main action.
- No minutes are shown before there are any.

## Tests

`live-page.test.ts` (each state on the page), `sharper-states.test.ts` (those of a longer run), `live-slice.property.test.ts` (any order
of events).
