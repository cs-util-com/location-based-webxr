# facing.ts

## Purpose

Which way an object at a mapped node faces when it carries no `direction`:
benches, bins, boards, machines, statues.

## Public API

- `facingYaws(items, features, frame) -> (number | undefined)[]` - one yaw per
  item (`{ position, kind }`), radians in `[0, 2 pi)`, undefined when nothing is
  near enough. A model's front is its local north at yaw 0.
- `normalYaw(yaw) -> number` - the same yaw in `[0, 2 pi)`.
- `FACING_REACH_M` (10), `FACING_WALL_M` (1).

## The order

1. A machine or board (`WALL_FIRST_KINDS`) within 1 m of a building outline
   faces away from it.
2. Towards the nearest path (`isRoad`) within 10 m. The outline of a square is
   no path: people cross it.
3. Away from the nearest building outline within 10 m.
4. Undefined; the caller seeds a yaw from the feature key.

The direction is that to the nearest point, which beside a straight path is
its perpendicular: neighbours along one edge turn alike.

## Where the numbers come from

Measured on nodes that carry a numeric `direction`, in ten cities (right means
within 45 degrees; chance is 25 %):

- Benches, nearest path within 10 m: 560 of 770 right. A reach of 5 m scores
  the same with fewer benches; between 10 and 20 m only 29 of 69 are right.
- Boards and machines, away from the wall: 6 of 6 right within 1 m, 2 of 6
  from 1 to 2 m, 1 of 5 from 2 to 3 m; the nearest path does better there.
  Few samples: provisional.
- Statues and memorials towards the path: 72 of 95 right.
- The outline of a square is the nearest line for 410 of 6,498 benches in nine
  cities. The 14 of them with a `direction`: 6 right and 8 opposite when it
  counts as a path, 7 right and 3 opposite when it does not. Provisional.

## Invariants & assumptions

- Nothing below ground counts, neither path nor wall.
- An item on the line itself (path 0.3 m, wall 0.02 m) has no side; the next
  rule decides.
- A guess. About a quarter of the benches look away from their path (a view, a
  square); only a `direction` tag settles those.
- Items are hashed, so cost grows with the segments, not items times segments.

## Tests

`facing.test.ts` - each rule and its reach, the order, neighbours alike, squares,
below ground, the yaw range. `testdata/sites/site-facing.test.ts` - against tagged
directions in the captured sites.

`facing.property.test.ts`: the search by squares turns each item as trying every
line would, and every turn lies in `[0, 2 pi)`.
