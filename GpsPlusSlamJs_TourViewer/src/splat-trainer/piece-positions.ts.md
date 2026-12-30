# piece-positions.ts

## Purpose

One answer to "the corrected positions of this piece", from the first of three
places that has them. The calculation takes minutes on a phone; its code is loaded
only when neither of the others answers.

## Public API

- `createPiecePositions(deps) -> PlacePiece`; `deps`: `inRecording`
  (`readRecordingPositions`), `kept` (`KeptPositions`), `lineUp` (loads the
  calculation), `library` (its version), `now` (ms).
- `PlacePiece` - `({ recording, inputs, planned, job, photos }, { signal, onFraction,
say }) -> Promise<...>`. **Never rejects.**
  - `{ kind: "corrected", job, bend, file }`: the job to train; `file` is the text of
    a `photo-positions/1.json` with this piece, null when it cannot be written.
  - `{ kind: "recorded" }`: nothing could be used.
  - `onFraction` is called only once the calculation starts, so a page shows its
    stage only then. `say` gets the lines for the log.

## The three places

1. **The recording's zip,** `photo-positions/1.json` in the recording's own folder.
   What the browser kept is not asked then.
2. **The browser's storage** (`kept-positions.ts`), under the recording's content key.
3. **The calculation** (`line-up.ts`). A usable result is then kept in the browser, beside
   those of the recording's other pieces.

- Text of the first two goes through `storedPiece` and then through `correctedJob`,
  as a fresh result does, so all three give the same job. What does not fit, cannot
  be read or gives no usable job is named in the log, and the next place is asked.
- **The calculation runs on the photos of the job,** which on a card with little
  memory are a part of the piece; that part is kept and found again on that card.
  Stored positions of the whole piece serve the part too (`stored-positions.ts.md`).
- `file` holds what the positions were stored or calculated for: with stored
  positions of the whole piece, every photo of it, also those this card left out.
- A storage that fails costs the calculation, never the run.

## The log

- "positions from the recording", "positions kept from an earlier run", "positions
  calculated in 84.0 s", or "positions as recorded: why, after 84.0 s".
- Before that, where it happened: "the positions in the recording are not used: why",
  "the positions kept in the browser are not used: why". After it: "the positions
  could not be kept in the browser: why".

## Tests

`piece-positions.test.ts`, on made-up recordings with a faked pose worker: each
place, the same job from all of them, a recording in a folder, whole piece and
part, a stored lens of another photo size, damaged and too large files, another
calculation, a lens that folds back, a full and a missing storage, no result.
