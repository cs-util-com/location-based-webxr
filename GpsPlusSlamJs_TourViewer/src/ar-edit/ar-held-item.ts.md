# ar-held-item.ts

## Purpose

What the tour draws of an item, moved along with the finger that holds it. The drawing itself is shown at the pose tried; the tour changes only when the finger lets go.

## Public API

- `createHeldItem()` -> `HeldItem`:
  - `show(root, group, from, to)`: shows `root`, which draws the item at `from`, at `to`. `group` is the odometry's node. Called each frame. Another `root` lets the one before go.
  - `leave()`: the item was written where it is shown, so the drawing stays there until the page puts its new one in its place.
  - `release()`: back to where the tour has it.
- `itemIn(root)`: the object under a preview's root that stands at the item's pose (the root itself where none is named).
- `shapeOf(root, sizeM)` -> `DrawnShape`: half the width and the height of what is drawn, whichever way it faces; `edgeM`, how high over the item's pose its lower edge is (a picture's pose is its middle, so it is below 0); `scale`, its folders'. A guess from the size while nothing is drawn (`null`, or a model still loading). What is flatter than 1 cm (a shadow, a mark on the ground) counts for the width only.

## Invariants & assumptions

- The root may hang anywhere: under the odometry's node, in a code's frame or at the scene's root. Only its `matrix` is written, never its position, so a page that moves the position meanwhile (an item that follows its geo) is still followed.
- A size is shown as a scale of the drawing. Where a kind draws a new size in another way, that shows once the edit is written.
- The nodes' world matrices are read through `matrixWorld.toArray()`.
- `leave()` keeps `matrixAutoUpdate` off on that root. A later `show` of the same root starts from there.
- A page that gives the root a new pose switches `matrixAutoUpdate` on again. The next `show` then starts from that pose, also in the middle of a hold.

## Tests

`ar-held-item.test.ts`.
