# facing.ts

## Purpose

Which way an object at a mapped node faces when it carries no `direction`:
benches, bins, boards, machines, statues.
[`furniture-layout.ts`](furniture-layout.ts.md) puts it together with the mapped
directions and moves bins to the side of their bench.

## Public API

Inside `mesh/` only.

- `facingYaws(items, features, frame) -> (number | undefined)[]` - one yaw per
  item (`{ position, kind }`), radians in `[0, 2 pi)`, undefined when nothing is
  near enough. A model's front is its local north at yaw 0. The bins among the
  items tell where the sides of the benches are, so they belong in one call.
- `normalYaw(yaw) -> number` - the same yaw in `[0, 2 pi)`.
- `FACING_REACH_M` (10), `FOUNTAIN_REACH_M` (12), `FACING_WALL_M` (1), `BENCH_WALL_M` (1.5),
  `STATUE_REACH_M` (5), `BESIDE_REACH_M` (3).
- For the layout: `nearSegments(items, reachM?)(lines)` (the segments within reach of each
  item), `linesOf`, `isHidden`, `isPath`, `isWaterOrFountain`, `vectorToSegment`.

No error modes.

## The order

A bench takes the first that applies:

1. Away from a wall, hedge, fence or house within 1.5 m: it stands against it.
2. Towards the nearest fountain within 12 m or open water within 10 m that it can see. Open
   water is an area, a coast, a river or a canal; no stream and no ditch.
3. Towards the nearest path within 10 m that it can see. But when that turns its
   back on a statue within 5 m (artwork, monument or memorial, not one that lies
   flat such as a plaque or a mural), towards the statue.
4. Away from the nearest wall or house within 10 m.
5. Undefined; the caller seeds a yaw from the feature key.

After 3 and 4, a bench that would have a bin within 3 m before it or behind it
turns square to that bin, the way that is nearer to what it had. "Can see" means
that no wall, hedge, fence or house stands in between.

Everything else:

1. A machine or board (`WALL_FIRST_KINDS`) within 1 m of a building outline
   faces away from it.
2. Towards the nearest path (`isRoad`) within 10 m.
3. Away from the nearest building outline within 10 m, else undefined.

The outline of a square is no path: people cross it. The direction is that to the
nearest point, which beside a straight path is its perpendicular: neighbours
along one edge turn alike.

## Where the numbers come from

Measured on 8,120 benches with a numeric `direction` in the stored map cells of 81
cities. Right means within 45 degrees; chance is 25 %. Berlin and Copenhagen hold
a third of them; without those two every comparison below comes out the same way.

- **All together:** the path alone is right for 67.6 % (opposite 16.2 %), these
  rules for 73.8 % (opposite 13.4 %).
- **Where a rule and the path disagree** (more than 45 degrees apart), the share
  that faces the thing against the share that faces the path, by distance:
  - Fountain: 65 / 5 % within 3 m (20 benches), 69 / 27 % to 5 m (26), 86 / 10 %
    to 8 m (21), 61 / 31 % to 12 m (36), 7 / 68 % to 15 m (28). A reach of 8 to 15 m
    changes the total by 0.2 points at most, and 12 to 13 m is the best.
  - Water: 64 / 25 % within 3 m (160), 72 / 14 % to 5 m (123), 60 / 29 % to 8 m
    (94), 44 / 35 % to 12 m (99). Streams and ditches: 1 of 21 faces them.
  - Artwork: 14 / 71 % within 3 m (14), 31 / 45 % to 5 m (29), 21 / 64 % to 8 m
    (53). **So no bench turns to a statue at its side.**
- **A statue at the bench's back is a choice, not a finding.** Of 26 benches whose
  path lies opposite an artwork, a monument or a memorial within 5 m, about as
  many face it as the path. A back turned on a statue is what looks wrong, so the
  tie goes to the statue. From 8 m on the path is clearly right.
- **Back to the wall:** right for 86 % of the 1,029 benches within 1.5 m of a wall,
  hedge, fence or house. All limits from 1 to 2.5 m give 72.7 to 73.1 % overall.
- **Out of sight:** with a wall between bench and path 2 to 5 m away, 5 to 10 %
  face the path and 80 to 94 % have the wall at their back.
- **Bins:** of 1,181 within 3 m of such a bench 96 % stand at its side. Where the
  path rule would put one before or behind the bench it is right for 19 % (24 of
  129), square to the bin for 46 %. The reach hardly matters: 73.5 to 73.7 %
  overall from 1.5 to 5 m.
- **No rule** came out of these: two benches rarely face each other (5 % of the
  pairs within 5 m); a row looks one way (75 to 81 %), which the path already
  gives; the outline of a playground lies behind the benches that stand in it.
- Boards and machines, away from a house within 1 m: 45 of 63 have it at their
  back; from 1 to 1.5 m 12 of 25. Statues: the path, 201 of 457 memorials.
- The path reaches 10 m: at 5 m it is right more often (76 against 69 %) and
  leaves 600 benches more without an answer.

## Invariants & assumptions

- Nothing below ground counts, neither path nor wall.
- An item on the line itself (path 0.3 m, wall 0.02 m) has no side; the next
  rule decides.
- **The order of the features does not matter:** of two lines equally far the one
  further west, then south, is taken.
- A gate does not open a wall here: a path seen through one counts as hidden.
- A guess. A quarter of the benches look elsewhere; only a `direction` tag
  settles those.
- Items are hashed, so cost grows with the segments, not items times segments.

## Tests

`facing.test.ts` - each rule and its reach, the order, what hides what, neighbours
alike, squares, below ground, the yaw range. `testdata/sites/site-facing.test.ts` -
against tagged directions in the captured sites.

`facing.property.test.ts`: the search by squares turns each item as trying every
line would, and every turn lies in `[0, 2 pi)`.
