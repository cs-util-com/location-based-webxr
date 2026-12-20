# step-page.ts

## Purpose

What the check pages that go step by step share (`theater-check.html`, `two-phones-check.html`): results kept in the browser, attempts that failed, and one file that leaves the page. Their common look is in `step-page.css`.

## Public API

- `browserStorage(doc) -> PageStorage` - `localStorage`, or one that keeps nothing where the browser forbids it.
- `loadKept(storage, key, list, isEntry) -> { entries, failures }`, `saveKept(storage, key, value) -> boolean`.
- `Failure`, `failureOf(step, at, error)`, `errorText(error)` - an attempt that failed, for the file and for the person; an error without words gives its name.
- `drawKeepingFocus(doc, draw)` - draws, then gives the focus to the button at the same place in its box when the draw replaced it. For a person with a keyboard or a screen reader.
- `roundNumbers` - the `JSON.stringify` replacer for both the store and the file.
- `shareResults(text, fileName, deps?)` - shares or saves the file and returns what to say; throws when no file left the page.

## Invariants & assumptions

- What is stored is checked on load: an entry of another shape is dropped, the others stay.
- `saveKept` never throws; `false` means the page has to warn before it is closed.
- Numbers are rounded to a thousandth, except smaller ones.

## Tests

- Through the pages: `theater/check-results.test.ts`, `theater/theater-check.test.ts`, `two-phones/check-results.test.ts`, `two-phones/two-phones-check.test.ts`.
