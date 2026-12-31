# `styles/unfinished-sheet.css`

## Purpose

The look of the page of incomplete recordings (`src/ui/unfinished-sheet.ts`) and its two dialogs. It is linked from `index.html` after `start-screen.css`, whose panel, head and colours the page uses.

## Scope

- Every selector is under `.uz` or one of the roots: `#unfinished-sheet` (a page of the start screen), `#unfinished-scrim` (z-index 80) and `.uz-dialog` (z-index 81). The dialogs lie over every page and below the toasts (z-index 100).
- The colour variables are on `.uz`, so nothing else on the page changes.
- The dialog is a sheet from the bottom on a phone and a centred box on a wide screen. With reduced motion, nothing animates.
- Keyframes start with `uz-`, so they cannot collide with the app's own.

## Tests

- `playwright-tests/session-packaging.spec.js`: no sideways scroll, no overlap, and the foot in view on a phone.
