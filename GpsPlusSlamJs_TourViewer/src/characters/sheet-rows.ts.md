# sheet-rows.ts

**Purpose:** says whether a sheet has one row of drawings or two, and which piece is in which. Used by `findFigures` in `sheet-cut.ts`.

## Public API

- `sheetRows(found, w, s): SheetRows | null`: `top` and `bottom` as `PieceGroup`s, left to right, or `null` for one row. `touch`: a drawing reaches from the middle of one row beyond the middle of the other. How many there are in a row is for the caller to judge. Never throws.
- `areAlike(found, top, bottom)`: one of `bottom` is as wide as one of `top` at 20 heights, on average within 0.1 of the widest place; `false` for an empty row. `medianOf(values)`: the upper median. Both for `sheet-grid.ts`, too.

## How two rows are told from a figure in two halves

A light belt goes with the background, and then each figure is two pieces, one above the other, as two rows are. The pieces are split into an upper and a lower part at every place between their middles, and a split is two rows when

- the smallest drawings of both parts are as tall as each other, but for a factor of 1.5, and their middles are at least 0.6 of a drawing apart;
- no drawing has two or more in its columns in the other row of which each is lighter than 0.6 of it. Those are the legs of a figure whose white shorts went with the background. How many drawings a row has does not tell: two rows with a shield beside a figure have five in one, and are cut rightly.
- **the space between them varies:** in each column, how far it is from the lowest pixel above to the highest one below. Along a cut belt that is the same everywhere, for its two edges run along each other. Between feet and a crown it is not: there are the gap between the legs, the shoulders beside the head, the round of the hair. What counts is the middle half of the distances over the columns of each lower drawing, of these the median drawing, as a share of a drawing's height: at least `rowSpread`.
- Up to 3 times `rowSpread` it could still be large round heads above their bodies, with the collar gone. Then a drawing below also has to be as wide as one above at 20 heights, on average within 0.1 of the widest place. Mirroring does not change that, so the back passes with the front.

Of several splits the one nearest to four and four counts, and of those the one with the largest distance between the pieces.

## Sweep

144 drawn sheets (`test-support/row-sheet.ts`) of six builds: a person, a large head, a robe, a large head under a flat hat in a robe, empty hands, a ghost (round above, straight below). One row with a belt of 5 % at 0.4 to 0.6 of the height, its edges parallel or as a wedge of up to 7 %, or belts of 2 to 11 % side by side; two rows 2, 10 and 20 % apart, with and without belts, and with a lower row of 85 %.

- `rowSpread`, sheets that are right: 0.02: 119, 0.04: 125, 0.06: 134, 0.07: 136, **0.08 and 0.09: 140**, 0.1: 137, 0.12: 136, 0.16: 134. Below, wedges and collars count as rows; above, the ghost's rows count as one. Everybody with legs or shoulders is right as two rows at any value up to 0.2.
- Of the 4 that are wrong at 0.08, two are a wide wedge under a head of 45 % in a straight robe, whose halves look like two figures. In the two others the raised staff touches the hem of the robe above it, which is refused as it should be.
- A second sweep over 192 sheets: 138 of the same six builds (one row with belts and without, two rows 2, 10 and 20 % apart) and 54 of a seventh, somebody in white shorts with the hands beside them (one row with heads of 15 to 30 %, the hip at 0.25 to 0.4 of the way down and shorts of 8 to 20 %; two rows). Of all these 191 are right with the values as they are.
  - The factor 3 of `rowSpread`: right from 3 to 5; at 2.5 one ghost with a belt and one in shorts are wrong, at 2 five ghosts and one in shorts, as belts count as rows.
  - The width from which two drawings face each other, 0.15 of a height: right from 0 to 0.3; at 0.4 the rows of narrow figures with empty hands count as one.
  - The share 0.6 for parts: right from 0.5 on; at 0.4 one in shorts is wrong, up to 0.3 six are, one of them cut into eight halves without a word. Above, a lower row that is drawn small could lose a figure beside something large.
- Not swept, for they only shut out what is far off: the factor 1.5, the distance 0.6, the width 0.1.

## Not found

- A figure as wide at its feet as at its crown and flat at both, such as a box: its rows look like halves.
- Two rows whose figures have a large head and empty hands, or white shorts over legs so light that they count as loose: they are taken for one row of figures twice as tall.
- Rows that touch in all four columns: four figures of twice the height.

## Example

```ts
const rows = sheetRows(findPieces(alpha, w, h), w, CUT_SETTINGS);
if (rows?.top.length === 4 && rows.bottom.length === 4) {
  // eight drawings
}
```

## Tests

`sheet-two-rows.test.ts`: eight in their order for five builds, with a weapon above the feet of the row over it, the three shapes of the picture, on transparency and on a colour, belts that are gone in one row, in two and in some, heads that came off, white shorts, something large beside a figure, a lower row of 80 %, missing drawings, rows that touch. `sheet-crowded.test.ts`: two rows of two, a figure in two halves.
