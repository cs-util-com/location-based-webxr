# carried-skeleton.ts

**Purpose:** the picture of a figure is cut to its mouths and its back. When the back is left out, or the sheet is cut anew, that edge is another one, and the points of a skeleton are parts of its height. This puts them where they were on the figure.

## Public API

- `restIn(idle) -> Rest`: the crown, the feet and the middle of the resting drawing in the picture that the skeleton is made for, counted as its points are.
- `carried(skeleton, from, to) -> Skeleton`: each point, those of held things included, on the same spot of the resting drawing.
- `restOfOldEdge(to, now, before) -> Rest`: for a new cut that gives the resting drawing itself another edge, such as a sword that it brings back. `to` is the drawing in its new picture; `now` and `before` are its boxes in the sheet (`SheetBox`, last column and row included). It gives where the old edge is in the new picture, to be handed to `carried`.

## Invariants & assumptions

- The mouth at rest is always one of the drawings that the edge comes from, so both `Rest`s are of the same drawing. Nothing of a body moves in its sheet, so its place there is what two cuts of it have in common.
- Nothing is rounded, so that the way there and back does not add up. Where nothing moved the same object comes back: a page knows the guess by that.
- A point can come to lie outside of the picture, when it was put onto air that is cut off now. It keeps its place on the figure, and is right again when the back is taken in. `skeletonIn` accepts that.

## Tests

`carried-skeleton.property.test.ts`: there and back, over a third edge, and a pixel of the sheet from two boxes. `carried-skeleton.test.ts`, with sticks and shadows of several lengths that a cut takes away and brings back; with a back that ends 150 pixels above the crown in `checks/theater-skeleton/figure-drawings.test.ts`.
