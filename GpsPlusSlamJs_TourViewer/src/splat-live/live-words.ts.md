# live-words.ts

## Purpose

What the live page says, from its state alone.

## Public API

- `wordsOf(state) -> { head, line }` - the card over the picture.
- `readingLine(state)` - the start page's line while the recording is read.

## Invariants & assumptions

- Pure. While it works by itself the card says that the page must stay open.
- An early stop is told with its reason; "can still be saved" only where that is true.
- What became of an export, then of a save, comes before everything else once the run is
  over. After an export alone the card says what Save is still for.
- A long recording is said to be trained in its first part only: while the photos are
  prepared, as training starts, at the end, and after a save or an export.

## Tests

`live-words.test.ts`; the export's words in `live-page.test.ts`.
