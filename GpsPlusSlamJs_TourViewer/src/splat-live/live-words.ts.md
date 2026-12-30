# live-words.ts

## Purpose

What the live page says, from its state alone.

## Public API

- `wordsOf(state) -> { head, line }` - the card over the picture.
- `earlierLine(state)` - the start page's line about a splat of an earlier visit; "" for none.
- `readingLine(state)` - the start page's line while the recording is read.

## Invariants & assumptions

- Pure. While it works by itself the card says that the page must stay open.
- That no copy is kept is said while it trains, in the card that fades.
- Wherever another recording would replace an unsaved splat, the words say so.
- An early stop is told with its reason, and that a reload goes on once the disk has
  confirmed a splat of this run; "can still be saved" only where that is true.
- What became of an export, then of a save, comes before everything else once the run is
  over. After an export alone the card says what Save is still for.
- A long recording is said to be trained in its first part only: while the photos are
  prepared, as training starts, at the end, and after a save or an export.

## Tests

`live-words.test.ts`; the export's words in `live-page.test.ts`.
