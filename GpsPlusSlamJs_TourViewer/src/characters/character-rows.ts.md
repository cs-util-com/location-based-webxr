# character-rows.ts

**Purpose:** puts the two rows of a character, each a picture of 2048 x 1024, one above the other into the picture of its file, the eight square drawings of a sheet of 16 under them, and takes such a picture apart again. The library keeps them apart.

## Public API

- `stackRows(upper, lower, actions?, lowerSizes?): Promise<Blob>`: a PNG of 2048 x 2048, `upper` in its upper half; with `actions` of 2048 x 3072, those in its lowest third, four in a row. The place of a `lower` that is `undefined` and of an action that is `null` stays empty. So does the cell of a drawing that is `null` in `lowerSizes`: the library keeps the picture of one that was left out. Rejects when one of them does not decode or the device draws no picture.
- `squareOf(row, i)`: a copy of drawing `i` of the eight out of that third.
- `rowsOf(tall, count)`: a decoded picture in so many rows of one height, as views on its bytes: nothing is copied, and a change of one is a change of `tall`. The height has to be a multiple of `count`; the caller has checked the size.

## Invariants

- At most one sheet's size is drawn of each row, at a whole pixel and unscaled, so no figure reaches into another row.
- **Memory:** one canvas of 16 MB (24 with `actions`), and beside it one decoded row of 8 MB at a time.
- **Soft edges are rounded once in a character's life.** A canvas keeps colours multiplied by alpha, so the first one a cut frame is drawn on changes the colour of see-through pixels. Doing it again gives the same value.
  - Measured in Chromium (software canvas) over all 256 x 256 pairs of colour and alpha, read back without a canvas: from the cut to the library, by at most 1 of 255 from alpha 128 on, 4 from alpha 32 on, more only where nearly nothing is seen (127 at alpha 1); shown over a background never more than 1. From the library to the file, from the file to the library, and after five more times there and back: 0, alpha too.
  - Not measured: a canvas on a graphics chip, and other browsers.

## Example

```ts
const picture = await stackRows(
  files.frames,
  files.bottom.picture,
  undefined,
  files.bottom.sizes,
);
const bytes = exchangeBytes(
  new Uint8Array(await picture.arrayBuffer()),
  files.record,
);
```

## Tests

`character-rows.property.test.ts` (the rows make up the picture again). `character-import.test.ts` (there and back on real PNG pixels, with a canvas that copies them). `playwright-tests/character-maker.spec.js`: the picture of a saved file in the browser, and that saving, importing and saving again gives the same pixels.
