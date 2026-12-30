# saved-view.ts

## Purpose

What the live page shows of a walk through finished splats beside the picture: the cover
while a part of it opens, what is wrong with it, and where a dropped file lands.

## Public API

- `COVER_HTML` goes under the page's own controls, `DROP_HTML` over them.
- `attachSavedView(root, onTrouble) -> { render, cover, edges, over }`. `render(state)` shows
  the viewer's state, `render(null)` nothing of it. `onTrouble(does)` hears the button of the
  page that says what is wrong. Throws where the markup is missing.

## Invariants & assumptions

- The words for what is wrong are the viewer's (`viewer-words.ts`), the looks its style sheet's
  (`#veil`, `#edges`, `#drop`, `.page`).
- The cover has words only while somebody has to wait behind it.
- Text from a file is never put in as markup.

## Tests

`live-opening.test.ts`, `playwright-tests/splat-open-saved.spec.js`.
