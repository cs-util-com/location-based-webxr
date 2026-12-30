# skeleton-overlay.ts

## Purpose

The lines and points of the skeleton, their names, those of the copies, and the drawings of the sheet with theirs, as elements of the page over the canvas.

## Public API

- `createSkeletonOverlay(host, onName) -> SkeletonOverlay`: `show(drawings)` for another figure, `draw(frame)`, `points()`, `nameAt(place)`, `widest()`.

## Invariants & assumptions

- All of it is as large on the screen at every zoom; only the names of the copies get smaller where these are small.
- Where the figure is less than 105 pixels high only the name of the chosen point is there: all fifteen would cover the copies and the drawings.
- An unsure point is a dotted ring and has a question mark. The point under a finger is an open ring, so that the picture is seen in it.
- The area of a held thing is a faint band under the lines, as wide as what stays stiff.
- The drawings are the lowest of all, under the copies. They hear no finger.
- A copy whose drawing has another stance says so under its name.
- A name is read out with the hand it belongs to where only its colour shows that.
- While a copy is selected the names are faint: its ring can lie under them.

## Tests

`playwright-tests/theater-skeleton.spec.js`.
