# trainer-page.css

## Purpose

The look of the splat trainer page, as the prototypes `public/prototypes/splat-trainer-r1-c-darkroom/` and
`splat-one-walk-one-splat/` have it. Imported by
`trainer-page.ts`.

## Contents

- Every rule, the tokens included, is scoped under the page root class
  `.splat-page` (`PAGE_CLASS`, added by `mountSplatTrainerPage`): no rule
  reaches `html`, `body` or anything outside the mounted element, and its animation is named `splat-pulse`. The page's
  `index.html` sets `body { margin: 0 }` itself.
- Colour tokens on `.splat-page` for dark (default) and light, through
  `prefers-color-scheme` (or a `data-theme` on the document root); `--print-paper` is the colour the picture has before the first look and is read by the practice pictures.
- One column of at most 560 px (`.app`), the drop area and its read bar
  (`.read-bar`, a `<progress>`), the cards (`.census-card`, `.warn-card`,
  `.next`, `.halt`), the picture (`.print`: frame, ring, mark, reasons, live
  line, practice note), the walked line (`.way`: grey, `.way-ok` green,
  `.way-now` filling, `.way-lost` dotted), the bar with its progress
  (`.bar-track`), the dialogs (`.veil`, `.modal`, `.loupe`, `.compare`) and the
  refusal card.
- States are driven by data attributes the view sets: `data-live`,
  `data-verdict` and `data-undecided` on the picture, `data-wide` on the
  dialog, `data-over` on the drop area.

## Invariants

- The page stays as wide as a phone's on every screen: one picture across a wide
  window would push its buttons out of it.
- In a window at most 500 px high (a phone on its side) the drop area and the
  refusal shrink, so their buttons show without scrolling.
- The bar stays at the bottom of the viewport and wraps: its progress takes a
  row, the words and the buttons the next one. The e2e
  (`playwright-tests/splat-trainer.spec.js`) checks every state of the page at
  360 x 740, 412 x 915 and 844 x 390, and the layout at 1024 and 1440.
- Any change is checked side by side against the prototype.
