# head-cut.ts

## Purpose

Tells the head from what rises beside it out of the body: a raised arm with a torch, a tail. All that is above the neck used to bend with the head, so a torch got a kink at the height of the neck.

## Public API

- `headCutOf(pictures, layout) -> HeadCut | null` - `pictures` show one figure in one place, all of one size; the first says where the head is, all of them where the line may go. `null`: nothing rises there, or it cannot be told from the head. Then the figure bends as one.
- `HeadCut` - `left`, `right` (a `CutLine` or `null`), the columns of the `neck`, its row `low`, and the `outline` of the head alone.
- `CutLine` - `at(y)`, the column in a row; `tip`, the last row in which nothing joins the two sides; `body`, where the arm begins at the neck. All in pixels from the left and the top.
- Nothing throws. `pictures` must hold at least one.

## How

- At the row of the neck, what is nearest to `layout.neckX` is the neck; each other piece is an arm. With one piece only, there is no cut. That costs one look through the three pictures when the figure is made, and nothing per frame.
- From between the two the cheapest line up is taken. Opaque pixels cost, clear ones hardly do, so it goes round the ear and under the brim of a hat.
- Where hat and arm touch, it goes through at the shortest place, along the edge of the arm. The two then part when the head turns away. The other ways are worse: a grid that is not cut smears the brim over the hand, and one that takes both as head bends the torch.

## Invariants & assumptions

- A plait or an ear that hangs past the neck stays with the head: it touches the head at its own top.
- Pictures of an open mouth count too: an arm that swings while it talks is not cut in two where that can be helped.
- The limits were varied on the figures of the tests. The first value on each side is where it goes wrong:
  - `STEEP` 2: good from 1 to 4. At 6 the line finds no way beside a large head with a near arm.
  - `ASIDE.solid` 2: good from 2 to 20. At 0.5 the line crosses the neck or the arm.
  - `ROOM` 0.03: good from 0.008. At 0.06 an arm close to a large head is not told from it.
  - `MOST_CUT` 0.1: good from 0.03 to 0.4. At 0.005 no touch is cut.
  - `RISES` 0.03: good from 0.01 to 0.06. At 0 plaits are cut off, at 0.12 a low torch bends with the hat it touches.
- A fist that touches a brim from below and does not rise beside it looks like a plait, and moves with the head.

## Example

```ts
const cut = headCutOf([idle, half, wide], layout);
const column = cut?.right?.at(y);
```

## Tests

- `head-cut.test.ts` - 72 figures (arm left and right, higher and lower, near and far, small and large heads), a brim that touches or not, a tail, an arm that swings; none beside a plain head, plaits, and an arm that lies on the face.
- `figure-grid.property.test.ts` - with grid and warp.
