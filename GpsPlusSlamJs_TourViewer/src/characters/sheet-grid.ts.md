# sheet-grid.ts

**Purpose:** says whether a square picture is a sheet of 4 x 4 drawings, and gives each pixel to the drawing of its cell. By its shapes such a sheet is one of eight figures, each made of two that stand one above the other, so it is asked for before the rows are (`sheet-analyze.ts`).

## The sheet

Square, 16 equal cells, every drawing inside its own: 1 to 8 as in a sheet of two rows, then strike, cast, guard, kneeling, sitting, and defeated on the back, on the side and face down (`POSE_NAMES` of `character-record.ts`).

## Public API

- `sheetGrid(alpha, w, h, s): SheetGrid | null`: `{ runs, owner }`, the boxes of the 16 drawings row by row and which of them (1 to 16) each pixel belongs to; `null` when the picture is no such sheet.
  - Throws `CutError` (step "poses") with the names of the drawings: `cell-crossed` for one that reaches out of its cell (both, where two touch), `cell-empty` for one that is missing (less than `looseFrac` of the heaviest).

## How a grid is told

- Width and height differ by at most 2 %.
- At least 12 of the 16 cells have a large piece (`largePieces`) of their own that reaches out of the cell by at most a tenth of it. So a few drawings may be missing or cross a line, and the refusal can name them.
- At least two of the last three lie: 1.5 times as wide as high. Eight figures whose belts went with the background are two pieces each and fill 16 cells, too, but no part of them lies.
  - Swept over drawn squares of one and two rows (seven builds, belts of 0 to 0.12 of the height at five places, straight and slanted, five distances of the rows, with and without white shorts): none of 3444 was taken for a grid. Judging by the space between the pieces instead took 65 of 2460 for one.
  - The price: a sheet of 16 whose defeated figures do not lie is not seen as one, and is cut or refused as two rows.

## Invariants

- All in a cell belongs to its drawing, a loose knife too. A speck of fewer than `islandMin` pixels makes no box larger and crosses no line.
- Pure; never reads outside the picture.

## Tests

`sheet-grid.test.ts`: all 16 in their order (transparent, on a colour, thin, broad), their line, scale and middle (`sheet-align.ts`), one that does not fit, the refusals by name, other grids, squares of four and eight with and without belts, and the bytes of sheets of four and eight as they were before.
