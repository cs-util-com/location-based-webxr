# `src/mesh/sloped-walls.ts`

## Purpose

Walls whose top follows the ground. A wall is as tall as its tag says everywhere
along it. Drawn level it is a cliff at the low end of a slope and buried at the
high one. A city wall up a hill, mapped as a building of 10 m, was 86 m tall at
its foot: a building runs from the lowest ground under it to its height over the
highest.

## Public API

Inside `mesh/` only.

- `addBand(builder, [from, to], thicknessM, heightsAt, footing)` - a wall along a line.
  Nothing for a line without length. Throws a `RangeError` for a thickness that is
  not a positive number (`barrierFootprints`).
- `wallArea(feature, frame)` - the polygons of a wall that the map gives by its
  outline, or undefined for everything else. `barrier-volumes.ts` draws these
  and `buildings.ts` leaves them out: one answer for both.
- `addWallArea(builder, rings, heightsAt, footing) -> forcedEars` - one such polygon,
  closed above.
- `WallFooting` - "terrain" or "deck", for a wall that a bridge carries.
- `WallHeights`, `WallHeightsAt` - the ground and the top at a point, metres. Its
  second argument stands in for a ground that is not known.

## The rule

1. **Heights are read every 6 m** along a wall, and it bends where a straight
   piece would leave the ground or the top by more than 0.3 m. On level and evenly
   rising ground a segment stays one piece.
2. **On a slope the foot goes 0.3 m into the ground**, for the piece is straight
   where the ground is not. Not on a bridge
   (`footing` "deck"): it would hang out under the deck.
3. **A wall by its outline** (`wallArea`) is
   - a `city_wall` (or `historic=citywalls`), or a `wall` or `hedge` with
     `area=yes` or a `building` tag other than `no`, above ground;
   - long and thin: less than 0.2 of the circle with the same outline (14 times as
     long as wide), and at most 6 m wide on average;
   - without a pitched `roof:shape`.
4. **Its top follows the ground all over** ([`draped-area.ts`](draped-area.ts.md)): the
   triangles join points across the wall and none runs along it over a bend.

## Invariants & assumptions

- **A house stays level**, and so do a tower of the wall and a wall with a roof.
- **A closed `barrier=wall` is a line round a yard**, however narrow the yard.
- `barrier=retaining_wall` keeps its two lines: its height comes from the ground
  behind each. `building=wall` without a `barrier` tag stays a building.
- **A segment is one body**, however often it bends: end faces between its pieces
  would show as dark lines across the wall.
- The sides are vertical, the normals of the top point straight up.
- An unknown height is that of the nearest known point before it on the segment,
  else after it, else 0.

## How the numbers were chosen

Measured on stored map data and heights of Prague, Lisbon, Hong Kong, Istanbul,
Athens, Hamburg, Seoul and Rome.

- **What it does:** barriers with a corner more than 3 m over their height above
  the ground: Prague 117 to 37, Lisbon 113 to 22, Hong Kong 43 to 9, Istanbul 8 to
  0, Seoul 19 to 0, Rome 8 to 1. In Prague those left are all retaining walls,
  which reach the ground behind them on purpose.
- **0.3 m:** triangles of all barriers in Prague (75,872 when level) at 0.05,
  0.15, 0.3 and 0.6 m: 96,280, 83,583, 78,282, 75,505. In Lisbon
  (60,285): 80,371, 69,972, 64,579, 61,362. The heights above are the same at each.
- **6 m:** 12 m saves 1 to 2 % of the triangles, and misses a sharp bend of the
  ground by twice as much.
- **0.2 of the circle:** 0.1, 0.15, 0.2, 0.3 and 0.5 find 12, 15, 16, 17 and 18
  walls in Prague, 7, 7, 8, 10 and 10 in Lisbon. At 0.15 a piece of a city wall on
  a slope stays a building; from 0.3 on towers are found.
- **6 m wide:** 3 to 6 m find the same; from 10 m on one more in Lisbon.

## Examples

```ts
const builder = new MeshBuilder();
addBand(
  builder,
  [a, b],
  0.4,
  (p) => {
    const ground = groundAt(p);
    return { ground, top: ground + 2 };
  },
  "terrain",
);
```

## Tests

`sloped-walls.test.ts`, through `buildBarriers` and `buildBuildings`: a long
segment on a slope and over a bend, a wall by its outline (its top, closed above,
drawn once), its foot on a bridge, no more triangles on even ground, no faces inside, ground known on one side only, what
is and is not a wall by its outline, and a gate in one, also at a corner and where
the outline starts, and a wall that is a part of a building: in place of its outline,
and under what stands on it. `sloped-walls.property.test.ts`: no corner without a number,
whatever is known of the ground, and at every point of the top of a wall with two arms,
on ground with up to three folds, its height within 1.5 m (the worst of 20,000 was
1.2 m).
