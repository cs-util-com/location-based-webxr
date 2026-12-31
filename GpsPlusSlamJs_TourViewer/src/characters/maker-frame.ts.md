# maker-frame.ts

**Purpose:** what the page that makes characters (`theater-skeleton.html`) and the Tour Editor, which shows it in a frame of the same origin, agree on.

## Public API

- `makerAsked(search) -> { isInEditor, isNew }`: what the query of the address asks for (`?in=editor`, `&start=new`). Anything else in it is ignored.
- `makerInEditor(url, isNew)`: the address for the frame.
- `offerEndOfWork(page, end)`: the page puts `end` onto its own window. `end()` resolves when nothing is being cut, saved or deleted any more; `false` when something went wrong meanwhile, which the page then shows.
- `endOfWorkIn(frame)`: that function, or `null` when there is none: an empty frame, a page that is still loading, or one of another site.

## Invariants & assumptions

- An empty frame stops the page in it at once. Without `end`, a character that is being saved would be lost, and one that was deleted a moment ago would still be there, because it leaves the device only when its Undo is gone.

## Tests

`maker-frame.test.ts`; both sides of it in `editor/characters-panel.test.ts` and `playwright-tests/editor3d-characters.spec.js`.
