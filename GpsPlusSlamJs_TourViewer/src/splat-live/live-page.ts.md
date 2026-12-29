# live-page.ts

## Purpose

What lies over the view: the start page, the thin line with its text, and the two
buttons at the end of a round.

## Public API

- `mountLivePage(root, deps) -> { view, stick, glide, overlay, dispose }`.

## Invariants & assumptions

- It uses the viewer's style sheet, so the root is `#viewer-root` with
  `data-phase` `empty` or `view`.
- One main button at a time. "Back to start" is there while the view is. "Copy log" is the viewer's.

`mountLivePage` also returns `overlay`, the root of the AR countdown. In measurement mode the panel calls `onAr` after the first step and offers Copy log with the results. Continue is left out in measurement mode, so that there is one main button; Save is there whenever a round is over. An unsupported device gets a sentence before file selection.

## Tests

`live-page.test.ts` (when Continue and Save show; saving, saved, failed, called off);
the rest in the browser run.
