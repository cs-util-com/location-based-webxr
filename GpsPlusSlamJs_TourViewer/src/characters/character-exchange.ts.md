# character-exchange.ts

**Purpose:** the character file people send each other: a PNG that shows all its poses, with the record in a `tEXt` chunk, and the checks that refuse a file in words before anything is added.

## The forms of a file

- **One row:** 2048 x 1024 pixels, four cells of 512 x 1024. Written for a character without a lower row.
- **Two rows:** 2048 x 2048, the upper row in the upper half and the lower one (back, step, raised, hurt) in the lower half. A drawing that was left out is an empty cell. Written for a character with a lower row.
- **All 16 drawings:** 2048 x 3072. The two rows as above, and in the lowest third the eight others, squares of 512 pixels, four in a row. The middle third is empty when the whole lower row was left out. Written for a character with at least one of the eight.
- **One row, and the lower one as a PNG of its own in the private chunk `gpLr`:** read, never written. A viewer shows only the upper four of it.

## Public API

- `TEXT_KEY`: the chunk key. `SHEET_W`, `SHEET_H`: the size of one row.
- `ImportRefusal { title, words }`: what the page shows when a file is refused.
- `inspectExchange(bytes, mime)`: `{ name, steady, describedAs, note, whyNameless?, isTall, bottom?, actions?, skeleton? }`, or throws `ImportRefusal`, checked in this order: a JPEG (sent as a photo), not a PNG, a damaged PNG, no transparency, the wrong size or shape, a newer format. A picture of the right shape and another size was "made smaller on the way"; a square and a picture of 2:3 are that for certain only with our text chunk, readable or not. Without one the words fit both a copy (a program that resizes drops the chunk) and any other picture. A record that does not read gives an empty name, and `whyNameless` says so to who is asked for one. `note` is for after the import: what did not come along.
  - `isTall`: the picture has more than one row. The caller takes it apart (`rowsOf` of `character-rows.ts`).
  - `bottom` is `{ sizes, png? }`; without `png` the row is the second one of the picture.
  - `actions`: the sizes of the eight drawings in the lowest third.
  - No `bottom`, but a note that only the upper four were taken: a record that tells of a lower row which is not in the file, and a lower row in either form without a record that reads and tells of it. Nobody knows then how large its drawings are, though they may be seen in the picture.
  - A `gpLr` that is there but broken or of another size is a damaged file. It is not looked at in a tall picture.
- `checkSheetPixels(img, isDrawn?)`: for one row; throws `ImportRefusal` when it lost its transparency, or when a cell holds no figure or a figure that touches the cell's sides. Cells for which `isDrawn` says no are not looked at.
- `exchangeBytes(picturePng, record, skeleton?)`: the file's bytes, for the PNG of one row, of both or of all 16 (`stackRows`). `libraryId` is left out, it belongs to one device, `leftOut`, for the file has none of those pictures, and so are `bottomRow` and `actions` when the picture has no place for them. `skeleton` is put into the record as `skeletonText` of `theater/kept-skeleton.ts` would write it; without one the record has no such field.
- `posesOf(bytes)`: a file of one row without the chunk of the lower row and without the skeleton in its record, all else byte for byte. Its record still tells of the row.
- `isCharacterFile(bytes)`: whether a record is in it, readable or not; false for anything else, and it never throws.
- `isAsLargeAsAll(bytes)`: whether it is a see-through PNG as large as a file of all 16 drawings; never throws. `standsAsCut(row)`: whether the figures of one row all stand on the line where the cut puts them, within 3 pixels. Together they know a file of 16 that lost its record from a sheet of that size.
- `exchangeFileName(name)`: a safe file name for the character.

## Invariants

- Whoever looks at a file that is written sees every pose that is in it.
- A page of an older version refuses a file of two rows, or of all 16 drawings, with "another shape"; loading the page again helps.
- `format` stays 1 with a skeleton: a page that does not know the field opens the character without it.
- A character without a skeleton gives the file it gave before files could have one, byte for byte.
- A character without the eight gives the file it gave before there were such sheets, byte for byte.
- The picture of a file with both rows can be brought to the maker as a sheet and is cut into eight again. With a drawing left out it is refused there, for a sheet of two rows needs four in each. So is the picture of all 16, which is no square: the page then sends the author to the import.
- The header checks run on the bytes, before decoding; the pixel checks sample every fourth pixel.

## Tests

`character-exchange.test.ts` (each refusal and their order, the skeleton in the record, the round trip with a non-ASCII name, what is said of a missing name, a lower row in the picture and in a chunk, missing, broken, without a record; a square and a 2:3 picture with a record and without; the bytes of a file of one row and of two). `character-import.test.ts` has the pixels there and back.
