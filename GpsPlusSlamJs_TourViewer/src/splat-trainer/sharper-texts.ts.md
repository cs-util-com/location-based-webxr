# sharper-texts.ts

## Purpose

What the page says about sharper versions, from the state alone. It promises
no number: the gain is small and may not be visible.

## Public API

- `nextCard(state)` - the card above the prints of a done run, or null.
  It names a failed sharper version, and says what is not saved is lost.
- `sharperBarText(state)` - the bar while one trains or waits for a choice.
- `startText(picked, open)`, `offerText(w)` - the buttons, with the minutes
  when they are known.
- `versionsInFileText(state)` - what the save dialog adds: undecided means the
  first version, and one still being made is not in the file.
- `sharperSay(w)`, `sharperMark(w)`, `sharperLive(w)`, `compareText(state, w)`,
  `KEEP_OPEN`.

## Tests

`sharper-page.test.ts`, through the mounted page.
