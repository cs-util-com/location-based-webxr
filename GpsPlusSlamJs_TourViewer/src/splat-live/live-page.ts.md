# live-page.ts

## Purpose

What lies over the view: the start page, the thin line with its text, and the two
buttons at the end of a round.

## Public API

- `mountLivePage(root, deps) -> { view, stick, glide, dispose }`.

## Invariants & assumptions

- It uses the viewer's style sheet, so the root is `#viewer-root` with
  `data-phase` `empty` or `view`.
- One main button at a time. "Back to start" is there while the view is. "Copy log" is the viewer's.

## Tests

Browser run.
