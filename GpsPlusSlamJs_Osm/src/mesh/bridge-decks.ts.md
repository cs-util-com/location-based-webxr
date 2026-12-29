# `src/mesh/bridge-decks.ts`

## Purpose

The one place that decides how high a bridge lies. A road is draped on the
ground, and under a bridge the ground is the river: a draped bridge runs down
the bank, lies on the water and climbs up again. Here a bridge keeps the
ground's height where it leaves the land and runs straight in between.

## Public API

- `withBridgeDecks(ground, features)` - `ground` with a `heightFor`, a
  `surfaceFor` and a `wallsFor` ([`ground-for.ts`](ground-for.ts.md)) for the
  bridges among `features` and the ways they raise.
  Returns `ground` itself when it is flat, has decks already, or there is no
  bridge.
- `waysAtBridges(features)` - the bridge ways, the raised ways (`layer` above 0),
  every way that shares a node with one or lies within 120 m behind it along the
  ways, and the mapped outlines: all that decides how the decks lie.
- `bridgeWaysBeyond(cells)` - reads every cell's `waysAtBridges` once and
  returns `(atOwn, isKnown?) => ways`: those of the other cells that belong to a bridge of
  `own`, also through raised ways, or that run within 80 m of one or of an
  outline: ways beside
  each other share a height and a surface. Also the bridges that can raise a way
  of the cell (`isKnown` by its key), and what can rise behind them. For a caller that builds cell by cell: the
  far bank can be in another cell.
- `streetsOf(features)`, `streetsBeyond(cells)` - the roads and tracks on land of each cell,
  and `(own, isKnown) => ways`: those only other cells have whose bounding
  box meets that of a bridge way, a raised way or an outline of `own`, widened
  by 40 m: more than pass under it. For `CityOptions.streets`.
- `isBridgeOutline(feature)` - inside `mesh/` only: a `man_made=bridge` area at
  or above the surface that is no road and no building.
- `isBridgeWay(feature)` - inside `mesh/` only: a road or railway track at or above the
  surface with a `bridge` tag other than `no`, and no stairs.

## The rule

1. **A deck** is all bridge ways joined by shared nodes, railway tracks
   included, also those marked disused (`isTrackKind`). A way with `layer` above 0 counts too without the tag where both its ends are on
   bridges, or one is and the other meets a second such way: the roadway
   through the towers of a bascule bridge.
2. **It is held** at the ground at every node where another road or track
   joins, or a square at ground level. At a joint with a way it is held higher
   where the ways there prove the ground too low
   ([`bridge-ramps.ts`](bridge-ramps.ts.md)) or the bridge needs room over a
   street ([`bridge-clearance.ts`](bridge-clearance.ts.md)). Ways that end side by
   side end level ([`bridge-ends.ts`](bridge-ends.ts.md)). Stairs are never part of a
   deck and do not hold it, also with a `bridge` tag: they climb to it from the
   quay. They stay on the ground.
3. **Every other node** takes the height a straight line between its
   neighbours has there, or the ground's where that is higher, or what a street
   under it needs: a string pulled tight over the ground.
4. An end nothing leads to stays level with the rest. A deck nothing leads to
   at all is held at its own ends; one without ends, a closed loop, stays on
   the ground.
5. **A monorail is a deck of its own**: one beam. It takes no height from the
   ways beside it and gives them none, and no wall, railing or lamp lies on it.
   A mapped outline takes its height only where no other way lies in it.
6. **Ways side by side on one bridge** then take one height
   ([`bridge-surfaces.ts`](bridge-surfaces.ts.md)).
7. Ground without a known height holds and pushes nothing: the deck goes on
   over it.

## What follows a deck

- Ways of the deck, and zebras on them. A zebra is painted on a road on land
  before a deck above it.
- A bridge's mapped outline: at the height of the ways whose pieces lie in it,
  on its own `layer`, or where none of them has that, on the layer most have. No
  way in it, no height.
- What says `location=bridge` or `bridge=*`.
- Barriers with `layer` above 0 near a deck, and barriers of which more than `DECK_REACH_M`
  and a tenth runs along a deck over mapped water: many bridge walls carry no tag at all. A
  quay railing passes under the bridge crosswise; its kinks measured at most
  20 m, on a promenade railing of 1.7 km. A `retaining_wall` holds earth.
- Points (lamps, bollards, benches, markers) with `layer` above 0 or in mapped
  water.

What does not: buildings and bridges mapped as building parts, trees, stairs,
points on land without a `layer` (they may stand under the bridge), and
walking people. A zebra on a bridge exactly above a road on land is painted on
that road. See the
[follow-up](../../docs/2026-12-27-0044-bridge-deck-leftovers-followup.md).

## Invariants & assumptions

- **Two bridges over each other** lie as their own ends say: only what is on land
  under a bridge asks for room.
- **Never under the ground**, so nothing is drawn lower than without a deck.
- **A road that is no part of a deck does not change**, but for the ways right
  behind its ends (`bridge-ramps.ts`).
- Between two decks the nearer one counts, and the higher of two equally near.
  Equally near is within 0.001 mm: a frame rounds a distance by about 1e-9 m, so an
  exact comparison would let each download's own frame pick the deck.
- The result does not depend on the order of the features. A deck whose far
  bank is missing lies level and settles when it is there.

## How the numbers were chosen

Measured on stored map data at ten river and city bridges; the reach and the
barriers at the nine of them that have mapped plates.

- `DECK_REACH_M`: share of bridge plate corners reached at 5 / 10 / 15 / 20 /
  30 / 40 / 60 m: 75 / 92 / 95 / 96 / 97 / 97 / 98 %; barriers 37 / 54 / 56 /
  56 / 59 / 62 / 66 %. Flat from 10 to 40 m; the lower end takes less that
  stands beside a bridge. A longer reach for plates alone was tried: from 21 m
  on it lifts plates to a deck of another bridge, by 3 to 7 m.
- The same 15 m as the least stretch of an untagged barrier: 14 to 18 m give
  the same barriers.
- `ALONG_SHARE`: a railing along the bank has 1 % of its length along decks,
  the walls of bridges 14 % and more; 2 to 13 % give the same barriers.
- `MAX_ROUNDS` and `SETTLED_M`: over seven cells the largest deck has 2472
  nodes (London's joined viaducts) and settles in 1548 rounds and about 0.2 s,
  2 mm off; the worst error in any city is 5 mm. The next largest has 866
  nodes and takes 20 ms.
  - **The limit** is the longest row of nodes, not their number: 1000 in a row
    are 0.03 m off after 0.3 s, 2000 are 0.1 m off after 1.4 s, 4000 are 0.8 m
    off after 5 s.
- `RELAXATION`: 1.9 to 1.98 cost the same. Tying it to the number of nodes was
  ten times slower on a large deck.
- **Looking back along the approach road was tried and dropped.** The bank is
  a median of 0.4 to 1.5 m lower at the bridge's end than 10 to 20 m before
  it, but raising the end makes a step at the joint.
- Deepest sag under the line from end to end, before and after: Rhine 8.4 and
  0.8 m, East River 22.2 and 0.2 m, Danube 7.3 and 0.6 m.
- Time: 25 to 220 ms for a dense city cell of 1.2 km, within the noise of
  `buildCity`.

## Examples

```ts
const ground = withBridgeDecks(cityGround(frame, field), features);
const roads = buildRoads(features, ground);
```

`buildCity` does this itself; a caller that also builds plates or markers
settles once and hands the same ground to all.

## Tests

`bridge-decks.test.ts`: the straight line, splits and branches, a missing far
bank, a hill, unknown ground, stairs, tower pieces, tunnels, what follows a
deck and what does not, two downloads, three property tests (one line, and a
branched deck: held at the joints, never under the ground, straight between
neighbours; the ends at the height of the way behind them) and a real bascule bridge.
