# character-canvas.ts

## Purpose

The 2D canvas painting of a character's look, ported from the station-blocks-7 prototype:

- the speech bubble with its tail;
- the name tag (pip);
- the scroll of the pop-up stage;
- the stage top, the backdrop arch and the blob shadow;
- the cut-out figure as it was drawn, without a rim, and a card-brown back with grain.

Layout (wrapping and sizes) is separated from painting, so it can be tested in node with an injected text measure.

## Public API

- `CHARACTER_SANS` and `CHARACTER_SERIF` (module-internal): font stacks.
- `MeasureText(text, font, spacingPx?)`, and the module-internal `canvasMeasure`, the real one, backed by a 2D context.
- `wordsOf(text)` and `wrapWords(words, maxW, width)`: greedy wrapping. A word wider than the line keeps a line of its own.
- Bubbles:
  - `BUBBLE` (pad 54, font 64, lineH 82, minW 440, maxW 1024, tailH 58, radius 44);
  - `bubbleLayout(content, measure)` returns `{w, h, bodyH, lines, tipX}`;
  - `bubbleTipX(w, side)`: the tail tip sits 30 px from the edge nearest the head.
- `PIP` and `pipLayout`; `scrollLayout` (its sizes, `SCROLL`, module-internal).
- Painters: `paintBubble`, `paintPip`, `paintScroll`, `paintStageTop`, `paintBackdrop` and `paintBlob`. Each returns `Painted {image, w, h}`, or `PaintedTail` with a `tipX`.
- Frames sheets (the tour format's fixed layout, `TOUR_CHARACTER_FRAMES`): four frames (`TOUR_CHARACTER_FRAMES.length`); `SheetCell`; `sheetCells(w, h)`: four equal cells in one row, left to right, a remainder of the width dropped, none for a sheet too small or not a size; `paintFrames(sheet)`: each cell on its own (`paintFigure`), in the sheet's order.
- The read-along: `BubbleContent.active` (the word sounding, -1 before the first; undefined draws the line plain) and `readAlongColour(i, active)`, the prototype's colours: said `#f4efe6`, sounding `#f6c45a` with a 5 px underline 12 px under the baseline, to come `rgba(244,239,230,0.46)`.
- `uprightFigure(source)` returns a canvas of the same picture the right way up, for a bitmap the decoder flipped for WebGL.
- `paintFigure(source)` returns `PaintedFigure {front, back, figureW, figureH, pad}`:
  - the source is scaled to at most `FIGURE_MAX_PX` (1024) high;
  - its soft edge is kept: no rim is painted, or fine hair could not blend with what is behind it;
  - `clearPad(h)` = `max(3, round(14/1024 * h))`, the clear margin around it.

## Invariants

- Widths are clamped to `[minW, maxW]`, so a long word never makes a canvas wider than 1024 px.
- The painters need a DOM canvas. Layout functions need only the measure.

## Deviations from the prototype

- The backdrop is the arch without the keep.
- The sheet's cells are cut by equal width: a sheet that does not follow the canonical layout is drawn wrongly, not detected (the format says so, `tour-characters.ts.md`).

## Tests

- `character-canvas.test.ts`: wrapping, the bubble width and its clamp, the tail tip, the pip and scroll sizes, the clear margin's size, the sheet's cells, the read-along colours and the middle of the blob shadow. It uses a mono measure of 30 px per character. `paintFrames` is followed on a synthetic sheet through a canvas fake that keeps only alpha (a mask): four cards of one size, each holding its own cell's figure and none of a neighbour's, the clear margin round it, and nothing for a sheet too small to cut. This replaced the views e2e's screen-box comparison, which could not see a wrong cut (the figure's plane is sized once, from the first pose); a wrong cell offset turns it red.
- The painted look is checked in the browser by `playwright-tests/character-views.spec.js`.
