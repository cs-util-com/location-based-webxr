# sheet-grid.ts

**Purpose:** says whether a picture is a sheet of 4 x 4 drawings, and gives each pixel to the drawing of its cell. By its shapes such a sheet is one of eight figures, each made of two that stand one above the other, so it is asked for before the rows are (`sheet-analyze.ts`).

## The sheet

Asked for is a square with 16 equal cells, every drawing inside its own: 1 to 8 as in a sheet of two rows, then strike, cast, guard, kneeling, sitting, and defeated on the back, on the side and face down (`POSE_NAMES` of `character-record.ts`). An image AI drifts from that, so the picture may have any shape and the rows any height, as long as it is clear whose each piece is.

## Public API

- `sheetGrid(alpha, w, h, s): SheetGrid | null`: `{ runs, owner }`, the boxes of the 16 drawings row by row and which of them (1 to 16) each pixel belongs to; `null` when the picture is no such sheet.
  - Throws `CutError` (step "poses") with the names of the drawings: `cell-crossed` for one that reaches out of its cell (both, where two touch), `cell-empty` for one that is missing (less than `looseFrac` of the heaviest). Where more than four reach out, no names but that the drawings are not in four equal rows (`detail.drawings` has them all).

## Where the rows are

In equal quarters of the picture. Where a large piece (`largePieces`) crosses such a line and the large pieces stand in exactly four rows with empty space between them, the lines are in the middle of that space, each less than half a cell from its place. A sheet that is all too low, or has rows of unequal height, is cut by them. The columns are always equal: a drawing that reaches into the next one is refused.

## How a grid is told

- At least 12 of the 16 cells have a large piece whose middle is in them. So a few drawings may be missing or touch, and the refusal can name them.
- And one of the last four lies. Eight figures whose belts went with the background are two pieces each and fill 16 cells, too, but nothing of them lies. Pieces above one another in a column count as one: the hips between a lost belt and lost white shorts are wide, but have legs below them. Either of these is enough:
  - It is 1.5 times as wide as high and 0.75 as long as a standing figure is tall (the median of the first or of the second row, the larger one).
  - It is 1.1 times as wide as high, as somebody curled up or seen from above is, and one of the second four has the shape of one of the first (`areAlike` of `sheet-rows.ts`). Under a lost belt the second four are legs.

## Sweep

Drawn pictures of one and two rows (`test-support/row-sheet.ts`), square, 3:2, 2:3, 4:3, 3:4, 16:9 and near the square, in seven builds. None was taken for a grid in

- 27552 with belts of 0 to 0.12 of the height at five places, straight and slanted, five distances of the rows, with and without white shorts;
- 9361 with all of that at random, also belts in some drawings only, at other heights in each, and a smaller lower row.

The numbers, over 10820 more at random, most of them with belts:

- 1.5 and 0.75: none is taken from 0.7 of the height on, or from 1.3 times as wide; 2 at 0.65 and 11 at 0.5. Drawn bodies are 0.9 to 1.04 long.
- 1.1: none from 0.8 on. Drawn bodies seen from high above are 1.24 and more.
- `ALIKE.most` of `sheet-rows.ts` (0.1): none up to 0.12, 7 at 0.15.

## Not found

- A sheet of 16 in which nobody lies, or in which all who lie are nearly as high as wide while no drawing of the second row is like one of the first: it is cut or refused as two rows.
- Five rows of four: they are cut as two rows.
- Where the rows are not equal, a loose piece beyond the middle between two rows goes to the wrong one.

## Invariants

- All in a cell belongs to its drawing, a loose knife too. A speck of fewer than `islandMin` pixels makes no box larger and crosses no line.
- Pure; never reads outside the picture.

## Tests

`sheet-grid.test.ts`: all 16 in their order (transparent, on a colour, thin, broad), also of sheets that drifted (other shapes of the picture, too low, uneven rows, curled up, seen from above), their line, scale and middle (`sheet-align.ts`), one that does not fit, the refusals by name, other grids, pictures of four and eight with and without belts and white shorts, and the bytes of sheets of four and eight as they were before. `sheet-grid.property.test.ts`: at random places each drawing gets all of its pixels, and one that strays is cut whole or the picture is refused.
