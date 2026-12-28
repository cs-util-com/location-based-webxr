# walk-texts.ts

## Purpose

Every sentence the splat trainer page says about the one splat of a walk, from
the state alone.

## Public API

- `censusLeadHtml(s)` - the card of a recording that was read, as markup.
- `headText`, `markText`, `liveText`, `wayText` - over, on and under the
  picture.
- `weakerText(s)` - "It is softer between 30 and 61 m.", for a part a class
  below the walk's verdict; "" for none.
- `missingTexts(s)` - what is said of the part without a splat and its button's
  words; null for none.
- `firstInsteadText(s)` - where there is no sharper version and the first one
  stands in.
- `offerTexts(s)`, `noSharperLeftText(s)`, `compareText(s)` - the sharper
  version: its card with the minutes it takes here, that there is none, the
  comparison.
- `stoppedText(s)`, `nothingText(s)`, `stopDialogText(s)`, `fileText(s)` - the
  cards of a stopped and of a fruitless run, the stop and the save dialog.
- `barTexts(s, bytes)` - the bar's two lines, null hides it; `bytes` is the
  size of the splats a save would write. While a stage nobody measured is still to
  come for a waiting piece (`linesUp`), it says what it does and no time.
- `heardText(s)` - what a screen reader hears of a change.
- `walkMetres(s)`, `KEEP_OPEN`.

## Invariants

- **No sentence numbers a piece or calls it a stretch:** a part of the walk is
  named by its metres.
- **"Ran out of memory" is said only when the trainer reported it.** Else the
  computing "stopped unexpectedly". "Two
  times" is said only when it was tried twice.
- No gain is promised for a sharper version, and no time before this device
  was measured.
- A save where the browser has no save dialog reads "Download started".

## Tests

Through the mounted page: `trainer-page.test.ts`, `sharper-page.test.ts`.
