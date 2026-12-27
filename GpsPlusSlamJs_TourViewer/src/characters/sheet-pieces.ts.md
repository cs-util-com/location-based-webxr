# sheet-pieces.ts

**Purpose:** finds the figures of a sheet as separate 2D shapes where no empty column lies between them (a torch of one figure above the axe handle of the next), and says which figure owns each pixel. Used by `findFigures` in `sheet-cut.ts`.

## Public API

- `SOLID` (128): the alpha from which a pixel is solid figure. Only solid pixels connect; a glow or a faint shadow does not.
- `FigureRun`: a pose's columns, rows and mass. `FigureShape` adds `cx`, its mean column.
- `findPieces(alpha, w, h)`: the 8-connected pieces of solid pixels, as row runs with a piece index and each piece's box and mass.
- `figureShapes(pieces, s)`: every piece of at least `looseFrac` of the largest one's pixels, left to right by mean column. Two pieces that stand one above the other (over a quarter of the narrower one's columns shared, under half of the shorter one's rows) are one shape: the halves of a figure whose light belt was cut away. Whether they are two rows of drawings is asked before (`sheet-rows.ts`). Marks the pieces. Of more than 64 such pieces none is joined: the picture is one of dots, with hundreds of thousands of them, and comparing each with each would not end.
- `largePieces(pieces, s)`: those that are not loose. `shapesInRow(pieces)`: the pieces of one row of a sheet of two as `PieceGroup`s (a shape and its pieces), left to right, unmarked. There two pieces are one shape when they share over half of the narrower one's columns, whatever their rows: a staff in the hand reaches as low as the legs that a belt cut off.
- `ownPixels(alpha, w, found, reach)`: the shape each pixel belongs to (1-based, 0 for none). A loose piece goes whole to the nearest shape within `reach` pixels, and may follow another loose piece (a spark above a detached flame); a glow pixel goes to the nearest owned piece. A piece left at `shape` 0 was too far.

None of them throws; an empty picture gives no pieces and no shapes.

## Example

```ts
const found = findPieces(alpha, w, h);
const shapes = figureShapes(found.pieces, CUT_SETTINGS); // left to right
if (shapes.length === 4) {
  const owner = ownPixels(alpha, w, found, 0.15 * 900); // 900: tallest pose
  const ofSecond = owner.filter((k) => k === 2).length;
}
```

## Invariants

- A connected piece is never split, and never shared between two shapes.
- `ownPixels` holds at most 255 shapes; `findFigures` calls it with four or eight.
- Distances are within 6 % of the true one (steps of 3 and 4 thirds of a pixel).
- Memory: the row runs follow the outline's length; `ownPixels` adds 3 bytes per pixel, only for a sheet whose columns overlap.

## Sweep

On a real transparent sheet (2496 x 1664, four figures with torch and axe, 0 to 25 shared columns, 20 sparks) and on synthetic ones (glow, shared columns 8 and 24, a figure in two halves, a detached flame, a faint and a solid bridge). "Right" means every solid pixel with its own figure.

- `looseFrac` (0.15): the real sheet is right from 0.001 to 0.9, the detached flame from 0.02. Below that a spark counts as a shape; at 0.97 the fourth figure, a little smaller without its torch, becomes loose. From 0.6 the single figures beside a joined pair become loose, and the refusal then names one pose instead of three.
- `poseFrac` (0.7): the real sheet is right from 0 to 0.95, wrong at 0.97 for the same reason. It decides what a part and what a drawing is, so it was swept from 0.5 to 0.8 over drawn figures of the same size with a further piece of 10 to 90 % of a figure:
  - A separate part beside one figure (a shield) is taken with the figure when it is lighter than `poseFrac` (at 0.7: up to 65 %, refused as a fifth shape from 70 %). In all four poses it is right up to 90 %, and so is a part that is one piece with its figure.
  - Three figures and a drawing, or a joined pair, two figures and a drawing, pass as four from `poseFrac` on (at 0.7: refused up to 65 %). So the one error is bought with the other; a pair of separate figures in one column group never passes.
  - With figures that differ by up to 12 % either way (3000 random sheets per share) a part of 50 % is always taken at 0.7, one of 60 % in 96 % of the sheets, and a drawing of 50 % never passes. At 0.4 a part of 40 % is refused in half of them; at 0.8 figures that differ by 20 % begin to be refused themselves.
- `looseReach` (0.15 of the tallest pose): the real sheet is right from 0.03 up (at 0.02 its farthest sparks are lost); the synthetic sparks, drawn farther out, need 0.1. 1 changes nothing on these sheets, but would pull a far label into a pose.
- `SOLID` (128): the real sheet is right from 16 to 240. At 100 and below a shadow of alpha 100 joins two figures.
- Stacking: a column share from 0.1 to 0.4 joins the two halves; at 0.02 neighbours join, at 0.5 the halves stay apart. The row share (0.5) is right from 0.02 to 0.9.
- **Time** (desktop, the real sheet): finding the poses takes about 230-280 ms, 13 ms of them for the columns; the whole cut is about 0.7 s. A sheet with empty columns pays only for the pieces: 691 ms against 662 ms at 2528 x 1696.

## Tests

`sheet-crowded.test.ts`: overlapping columns on transparency and on a flat background, no neighbour's pixels in a frame, sparks, glow, a detached flame, a far speck and a far drawing, a solid and a faint bridge, two rows, a figure in two halves, and a property over size, overlap and glow. The sheets come from `test-support/crowded-sheet.ts`.

`sheet-comparable.test.ts`: a large part beside a figure, a drawing that makes the count four, a pair of light figures, and pictures of hundreds of thousands of dots.
