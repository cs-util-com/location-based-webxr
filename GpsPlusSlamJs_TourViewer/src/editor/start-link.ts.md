# `start-link.ts` - the link that opens the example

## Purpose

`/tour/edit?start=example` opens the example tour with no click, for a
public post that shows the editor at work. This module says what an address
asks for; `edit-main.ts` opens it, through the same `openExample` the start
card's button runs.

## Public API

- `readStartLink(search): StartLink | null` - `search` is
  `location.search`. `"example"` for `start=example`; null for no such
  parameter, an empty or unknown value, or another spelling (names and
  values are case-sensitive). Of a repeated parameter the first counts, as
  for the globe's knobs. Other parameters beside it change nothing. Never
  throws.
- `StartLink` - what a link can open: `"example"`.
- `EXAMPLE_FETCHING` - "Fetching the example tour…", the words while the
  example is fetched, for the link and for the start card.

## Invariants

- The same rule stands in `edit.html`'s first script (`#start-link-paint`),
  which marks `body[data-start]` before anything is painted: a module runs
  only after the first paint. The words stand in `#start-loading`. The test
  runs that script over the same cases and compares the words.
- The loading line always ends: in the 3D view or its cannot-open page, in
  the start card (a failed fetch, or none answered within a minute), or in
  the words that the editor could not be loaded (the page's script).
- Reading changes neither the address nor the history, so a reload opens
  the example again.

## Example

```ts
readStartLink("?globe=1&start=example"); // "example"
readStartLink("?start=other"); // null
```

## Tests

- `start-link.test.ts` - the cases above for the function and for the
  page's script, and the words.
- `first-paint.test.ts` - what `body[data-start]` shows and hides.
- `playwright-tests/editor-entry.spec.js` "the link that opens the
  example" - the loading line before the editor's code is there, the card
  never seen, nothing asked, a failed fetch, one that never answers, an
  editor that cannot load, an earlier visit's draft, a
  reload. `playwright-tests/editor3d-globe-start.spec.js` - the flight and
  the landing on a phone and a desktop.
