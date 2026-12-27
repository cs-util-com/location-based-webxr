# trainer-page.css

## Purpose

The look of the splat trainer page, taken from the chosen prototype's
stylesheet (`public/prototypes/splat-trainer-r1-c-darkroom/darkroom.css`)
with the prototype's own state switcher removed. Imported by
`trainer-page.ts`.

## Contents

- Every rule, the tokens included, is scoped under the page root class
  `.splat-page` (`PAGE_CLASS`, added by `mountSplatTrainerPage`): no rule
  reaches `html`, `body` or anything outside the mounted element, and the
  two animations are named `splat-pulse` and `splat-flash`. The page's
  `index.html` sets `body { margin: 0 }` itself.
- Colour tokens on `.splat-page` for dark (default) and light, through
  `prefers-color-scheme` (or a `data-theme` on the document root); `--print-paper` is the colour a print shows
  before its first picture and is read by the practice pictures.
- Page grid (header, main, bar), the drop area and its read bar
  (`.read-bar`, a `<progress>`), census and warning cards,
  the contact sheet (`.sheet`, `.print` and its frame, ring, mark,
  reasons, progress, live line, stamp, and the practice note
  `.print-practice`), the bar with its strip, the
  dialogs (`.veil`, `.modal`, the closer look) and the refusal card.
- States are driven by data attributes the view sets: `data-status`,
  `data-verdict`, `data-decision`, `data-stage` on a print, `data-v` on a strip
  segment, `data-dim` on the sheet, `data-wide` on the dialog,
  `data-over` on the drop area, `data-flash` on a print just shown.

## Invariants

- The sheet has one column in a window at most 560 px wide: two leave no room
  for a print's caption.
- In a window at most 500 px high (a phone on its side) the drop area and the
  refusal shrink, so their buttons show without scrolling.
- The sheet keeps 16 px gaps and its columns at 1024, 1280 and 1440 px
  wide; the bar stays at the bottom of the viewport. The layout e2e
  (`playwright-tests/splat-trainer.spec.js`) pins these.
- **In a window at most 700 px wide the bar wraps**: the strip takes a row,
  the words and the buttons the next ones, and the buttons wrap too; in one
  row the buttons left the screen. The same e2e checks every state of the page
  at 360 x 740, 412 x 915 and 844 x 390.
- Any change is checked side by side against the prototype.
