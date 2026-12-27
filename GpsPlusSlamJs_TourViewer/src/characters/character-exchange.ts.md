# character-exchange.ts

**Purpose:** the character file people send each other: the four-pose PNG sheet with the record in a `tEXt` chunk and the lower row, if there is one, as a PNG of its own in the private chunk `gpLr`, and the checks that refuse a file in words before anything is added.

## Public API

- `TEXT_KEY`: the chunk key.
- `ImportRefusal { title, words }`: what the page shows when a file is refused.
- `inspectExchange(bytes, mime)`: `{ name, steady, describedAs, note, whyNameless?, bottom? }`, or throws `ImportRefusal`, checked in this order: a JPEG (sent as a photo), not a PNG, a damaged PNG, no transparency, the wrong size or shape (four 512 x 1024 cells), a newer format. A record that does not read gives an empty name, and `whyNameless` says so to who is asked for one. `note` is for after the import: what did not come along.
  - `bottom` is `{ sizes, png }`. A record that tells of a lower row which is not in the file (something on the way dropped chunks it does not know) gives a note, and so does a lower row without a record that reads: nobody knows then how large its drawings are. One that is there but broken or of another size is a damaged file.
- `checkSheetPixels(img, isDrawn?)`: throws `ImportRefusal` when the decoded sheet lost its transparency, or when a cell holds no figure or a figure that touches the cell's sides. Cells for which `isDrawn` says no are not looked at.
- `exchangeBytes(sheetPng, record, bottomPng?)`: the file's bytes; `libraryId` is left out, it belongs to one device.
- `withoutBottom(bytes)`: such a file without the chunk of the lower row, all else byte for byte. Its record still tells of the row.
- `exchangeFileName(name)`: a safe file name for the character.

## Invariants

- The lower row is in a chunk and not in the picture: the four poses stay the bytes they are, and a page or a viewer that does not know of it reads the file as before. The price is that a viewer does not show it.

- The header checks run on the bytes, before decoding; the pixel checks sample every fourth pixel.

## Tests

`character-exchange.test.ts` (each refusal and their order, the round trip with a non-ASCII name, what is said of a missing name, a lower row there and back, missing, broken and replaced).
