# skeleton-overlay.ts

## Purpose

The lines and points of the skeleton, their names, those of the copies, and the drawings of the sheet with theirs, as elements of the page over the canvas.

## Public API

- `createSkeletonOverlay(host, onName, onDrawing) -> SkeletonOverlay`: `show(drawings)` for another figure, `draw(frame)`, `points()`, `nameAt(place)`, `drawingAt(place)`, `widest()`. `onName` and `onDrawing` hear the keyboard only; a finger is the matter of the page.

## Invariants & assumptions

- All of it is as large on the screen at every zoom; only the names of the copies get smaller where these are small.
- No name lies over a copy or a drawing (`name-places.ts`).
- Where the figure is less than 105 pixels high only the name of the chosen point is there: all fifteen would cover the copies and the drawings.
- An unsure point is a dotted ring and has a question mark. The point under a finger is an open ring, so that the picture is seen in it.
- The area of a held thing is a faint band under the lines, as wide as what stays stiff.
- The name under a drawing is the same element for the next pictures and the next figure, so that the keyboard focus stays there and comes back to it from the sheet of the drawing.
- The drawings are the lowest of all, under the copies. A finger is taken for the nearest one, within 44 pixels at least. One that is left out is faint and says so, and what a check found is one line under its name.
- A copy whose drawing has another stance says so under its name.
- A name is read out with the hand it belongs to where only its colour shows that.
- While a copy is selected the names are faint: its ring can lie under them.

## Tests

`playwright-tests/theater-skeleton.spec.js`.
