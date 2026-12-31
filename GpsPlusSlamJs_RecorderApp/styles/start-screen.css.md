# `styles/start-screen.css`

## Purpose

The look of the start screen and its pages (`src/ui/start-screen.ts`), light and dark. It is linked from `index.html` after `app.css`.

## Scope

- Everything is under `.start` (`#setup-modal`) or starts with `.start-`. The colours are variables on `.start`, dark by default, light with `prefers-color-scheme: light`.
- Three layouts: the panel under the drawing on a phone, beside it in landscape, and a panel at the side of a wide screen.
- A row folds by its grid track (`.start-fold.is-gone`) and is then `visibility: hidden`, so it takes neither taps nor the focus.
- The list scrolls, the line and the main button below it do not: the button stays on the screen.
- Tap targets are at least 44 px high.
- With reduced motion, nothing folds or moves by animation.
- Leaflet's own controls get the size and the colours of the panel.

## Tests

- `playwright-tests/setup-modal.spec.js`: button and tap targets at 412x915, 360x740, 915x412 and 1280x800.
- `src/no-external-page-assets.test.ts`: the file is linked.
