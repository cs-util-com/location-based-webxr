# character-exchange.ts

**Purpose:** the character file people send each other: a PNG that shows all its poses, with the record in a `tEXt` chunk, and the checks that refuse a file in words before anything is added.

## The forms of a file

- **One row:** 2048 x 1024 pixels, four cells of 512 x 1024. Written for a character without a lower row.
- **Two rows:** 2048 x 2048, the upper row in the upper half and the lower one (back, step, raised, hurt) in the lower half. A drawing that was left out is an empty cell. Written for a character with a lower row.
- **One row, and the lower one as a PNG of its own in the private chunk `gpLr`:** read, never written. A viewer shows only the upper four of it.

## Public API

- `TEXT_KEY`: the chunk key. `SHEET_W`, `SHEET_H`: the size of one row.
- `ImportRefusal { title, words }`: what the page shows when a file is refused.
- `inspectExchange(bytes, mime)`: `{ name, steady, describedAs, note, whyNameless?, isTall, bottom? }`, or throws `ImportRefusal`, checked in this order: a JPEG (sent as a photo), not a PNG, a damaged PNG, no transparency, the wrong size or shape, a newer format. A picture of the right shape and another size was "made smaller on the way"; a square is that for certain only if it has our text chunk, readable or not. Without one the words fit both a copy of two rows (a program that resizes drops the chunk) and any other picture. A record that does not read gives an empty name, and `whyNameless` says so to who is asked for one. `note` is for after the import: what did not come along.
  - `isTall`: the picture has two rows. The caller takes it apart (`rowsOf` of `character-rows.ts`).
  - `bottom` is `{ sizes, png? }`; without `png` the row is the lower half of the picture.
  - No `bottom`, but a note that only the upper four were taken: a record that tells of a lower row which is not in the file, and a lower row in either form without a record that reads and tells of it. Nobody knows then how large its drawings are, though they may be seen in the picture.
  - A `gpLr` that is there but broken or of another size is a damaged file. It is not looked at in a tall picture.
- `checkSheetPixels(img, isDrawn?)`: for one row; throws `ImportRefusal` when it lost its transparency, or when a cell holds no figure or a figure that touches the cell's sides. Cells for which `isDrawn` says no are not looked at.
- `exchangeBytes(picturePng, record)`: the file's bytes, for the PNG of one row or of both (`stackRows`). `libraryId` is left out, it belongs to one device, and so is `bottomRow` when the picture has one row.
- `withoutBottom(bytes)`: a file without the chunk of the lower row, all else byte for byte. Its record still tells of the row.
- `isCharacterFile(bytes)`: whether a record is in it, readable or not; false for anything else, and it never throws.
- `exchangeFileName(name)`: a safe file name for the character.

## Invariants

- Whoever looks at a file that is written sees every pose that is in it.
- A page of an older version refuses a file of two rows with "another shape"; loading the page again helps.
- The picture of a file with both rows can be brought to the maker as a sheet and is cut into eight again. With a drawing left out it is refused there, for a sheet of two rows needs four in each.
- The header checks run on the bytes, before decoding; the pixel checks sample every fourth pixel.

## Tests

`character-exchange.test.ts` (each refusal and their order, the round trip with a non-ASCII name, what is said of a missing name, a lower row in the picture and in a chunk, missing, broken, without a record; a square picture with a record and without). `character-import.test.ts` has the pixels there and back.
