# character-file.ts

**Purpose:** a character of the library as one file, given away by the maker and by the page of the skeletons with the same words.

## Public API

- `characterFile(lib, id) -> { file, isRowLost }`: the exchange PNG with both rows, the eight drawings, the record and the skeleton. `isRowLost`: the record tells of a lower row whose picture is gone; the file then has the upper four poses. Rejects when the character is gone.
- `giveCharacterFile(library, { libraryId, name }, toast)`: shares it on a phone when the browser can, else downloads it, and says what became of it. Never rejects. A share sheet that was closed is no failure: nothing is said.

## Invariants & assumptions

- **Nothing of a drawing that was left out goes into the file,** neither its picture nor its size, though the library keeps both.
- The record inside the file tells only of the drawings that are in it.
- A share that fails for another reason than being closed falls back to the download.

## Tests

`character-file.test.ts` (the content of the file, nothing of a drawing that was left out, download, closed share sheet, lost row, a character that is gone); `character-maker.spec.js` and `theater-skeleton.spec.js` take a real download.
