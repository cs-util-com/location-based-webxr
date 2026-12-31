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
- `FACING_REACH_M` (10), `FACING_WALL_M` (1), `BESIDE_REACH_M` (3), in metres.
- For the layout: `nearSegments(items, reachM?)(lines)` (the segments within reach of each
  item), `linesOf`, `isHidden`, `isPath`, `isWaterOrFountain`, `vectorToSegment`,
  `FOUNTAIN_REACH_M` (12).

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
turns square to that bin, the way that is nearer to what it had, or the other way
when that one has a statue within 5 m behind it.

"Can see" means that no wall, hedge, fence or house stands in between, with two
exceptions:

- Water and a fountain are seen over a barrier of at most 1.2 m, the eye height of
  who sits there. The height is the one navigation uses (`resolveBarrier`): an
  untagged fence and retaining wall are that low, an untagged wall and hedge are not.
  An untagged retaining wall can be drawn taller, where the ground rises behind it
  (`barrier-volumes.ts`); that does not count here.
- One sees through under an open roof (`building=roof`, `building=carport`). A bench
  within 1.5 m of its edge still has it at its back.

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
a third of them; without those two every comparison on them comes out the same way.

The counts for barriers and open roofs come from a second sample: 8,032 benches with a
numeric `direction` in 82 cities. What the rules do with them changes too few benches
to move the total there: it stays at about 73 % right (middle map cells of those
cities, 2,641 benches).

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
- **A barrier at hand and water behind it** (second sample): of 25 benches with a barrier within 1.5 m
  and water beyond it 20 look away from both and 5 at the water. **So the back stays
  to the railing.** Fence: 13 away, 5 at the water (18); retaining wall 5 and 0 (5);
  wall 2 and 0 (2). Water within 3 m: 14 and 0; 5 to 9 m: 6 and 5. They stand in few
  places (13 by one river, 5 by one pond), so this is thin. No fountain case. Turning
  every bench at a low barrier to the water in reach changes 40 mapped benches: 18
  right instead of 35.
- **A barrier further off, water behind it** (second sample): fence 11 of 15 face the water, retaining
  wall 5 of 5, wall 3 of 6; fountains behind a wall 12 of 18, in one place. Looking
  over what is 1.2 m or lower changes 19 mapped benches: 14 right instead of 7. A
  limit of 1.5 m gives the same, one of 1.1 m loses 8 of the 19; at 2 m and more, where an untagged wall
  hides nothing either, 15 further benches change, 8 right instead of 5, two cities
  for it and two not.
- **Open roofs** (second sample): 33 benches stand within 1.5 m of the edge of one, 27 with their back
  to it, many of them in shelters. Not counting the edge as a wall changes 27 mapped
  benches: 5 right instead of 20. **So it stays a wall to lean on.** None of the
  mapped benches has a path or water hidden behind one; that it hides nothing is a
  choice.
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
- A point tagged as a building is no house: it has no outline.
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
