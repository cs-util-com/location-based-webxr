# character-import.ts

## Purpose

"Import character...": one flow for the character maker's library and the
tour editor's Characters list. It reads a character file (the exchange PNG
with the character's name inside, or a bare sheet), refuses it in
words where it cannot be a character, and asks for a name where none came
with it. Both places therefore refuse the same files with the same words.

## Public API

- `readCharacterFile(file: Blob): Promise<AcceptedCharacter>` - checks the bytes
  (`inspectExchange`), decodes them as a PNG (`decodePicture`), checks the
  pixels of each row (`checkSheetPixels`) and cuts the first pose out as its
  own picture. A picture of two rows is taken apart into two of one.
  Throws an `ImportRefusal` (title and words) for a file that is no
  character; a picture that does not decode is "This picture could not be
  opened".
- `IMPORT_MAX_BYTES` (32 MiB): `readCharacterFile` refuses a larger file by its size before reading it ("This file is too large to be a character"). An exchange file is two rows of 2048 x 1024 pixels, in one PNG or in two, at most about 17 MB uncompressed.
- `createImportFlow(deps): ImportFlow` - `(file: Blob) => Promise<AcceptedCharacter | null>` with `cancel()`, which settles an open name question with `null`, quietly (the page closed or moved on, so Import is never left disabled).
  - `deps.errBox` - where a refusal card is drawn (title, words, "Nothing was
    added.", "Choose another file", "Close"); the refusal is also toasted as
    "Not imported: <title>".
  - `deps.askBox` - where the name is asked for when the file carries none
    ("Import it" / "Cancel"; an empty name shows "Give it a name first").
    Cancel toasts "Not imported".
  - `deps.chooseAgain` - the refusal card's "Choose another file".
  - `deps.toast(message, error?)` - the place's own toast.
  - `deps.read` - the reader, `readCharacterFile` unless a test stands in.
  - `deps.during(phase, work)` - runs each phase, `"reading"` and then (for
    a file without a name) `"asking"`, so the page shows which one is under
    way ("Reading the file..." / "Waiting for a name..." on its button).
  - Resolves to the accepted character (with the name given), or `null` when
    refused or cancelled. A second file while a name is being asked for
    cancels that question (it resolves `null`).
- Type `AcceptedCharacter` (`name`, `steady`, `describedAs`, `framesBlob`,
  `imageBlob`, `bottom?` as the library takes it, and `note`: what did not
  come with the file, for the name question and for the place to say after it;
  empty for nothing; `whyNameless`:
  for the question about the name alone, never said after it).

## Invariants and assumptions

- Nothing is saved here: the caller saves the accepted character (to the
  library, and in the editor also into the tour).
- `framesBlob` is always one row of 2048 x 1024, and so is `bottom.picture`: a
  tour is made with the frames, and would carry the lower row a second time,
  unread. A file of one row keeps its bytes (but for a lower row in a chunk).
  The halves of a tall one are written anew, which changes no pixel that a
  canvas wrote before (`character-rows.ts.md`).
- A tall picture is decoded once; up to three buffers of 16 MB (bitmap, canvas,
  pixels) are held for that moment. Its halves are views on the same
  bytes, and each is drawn on a canvas of its own (8 MB).
- Every name and word drawn into a card is escaped.
- An unexpected error (not an `ImportRefusal`) is still refused in words:
  "This file did not work".

## Examples

```ts
const importFlow = createImportFlow({ errBox, askBox, chooseAgain, toast });
const accepted = await importFlow(file);
if (accepted)
  await library.save({
    ...accepted,
    frames: accepted.framesBlob,
    image: accepted.imageBlob,
    ...(accepted.bottom && { bottom: accepted.bottom }),
  });
```

## Tests

- `character-import.test.ts` (jsdom, a stand-in reader) - a refusal draws its
  card and toast; an unexpected error is refused in words; a named file
  resolves at once; an unnamed one asks, an empty name is refused, a name
  given resolves; what is said of the name in the question and what of the
  lower row after it; the reading and asking phases in order (a named file
  only reads); `cancel()` settles an open question quietly; a file over
  `IMPORT_MAX_BYTES` refused without being read; Cancel resolves `null`;
  a second file cancels the open
  question.
- The reader on real PNG pixels (`test-support/pixel-canvas.ts`): eight figures
  in the picture and back in their cells, a drawing left out, the lower row in a
  chunk, one row byte for byte, a tall picture without its record, a fault in
  either half, a file that is cut off or does not decode. Else it is covered through the maker's browser tests and the
  exchange checks in `character-exchange.test.ts`.
