# `src/mesh/bridge-ramps.ts`

## Purpose

The land at the ends of a bridge. A terrain model smooths embankments and quay
walls away, so a bridge starts too low, or the track behind it falls into a
hollow that no train could cross. The way itself proves the ground wrong: it
loses height only as fast as such a way can. Here the ways near a bridge's end
hold it, and the ways behind it, up by that slope.

## Public API

Inside `mesh/` only.

- `rampsAt(joints, ways, isDeck, { frame, groundHeightM }, clear, level)` -
  `{ leastAt, ramps }`: the least height at each node round the `joints`
  (where bridges meet the land; minus infinity where nothing says one) and of the
  decks, and the
  ways on land that lie over the ground, with their points in pieces. The pairs
  in `level` ([`bridge-ends.ts`](bridge-ends.ts.md)) take one height.
- `waysToward(joints, at)` - the ways within `RAMP_REACH_M` along the ways:
  what one cell must know of another. `waysByNode(ways, isNear?)` gives `at`, for
  all nodes or for those `nearTo(joints)` lets pass.
- `heightOnRamp(ramp, { frame, groundHeightM })` - the height a raised way gives
  its things: that of its middle line where it rises, else the ground's.
- `wallsOf(ramp, { frame, groundHeightM })` - the upright walls under a settled
  ramp, down into the ground.
- `buildRampWalls(features, { wallsFor })` - the same as one mesh per way.
- `slopeOf(way)` - the most a way loses per metre; undefined for a funicular, a
  rack railway and a monorail.
- `nodeKey(position)` - the key by which ways share a node.

## The rule

1. **A reason is the ground within 20 m** of a bridge's end, along the ways.
   Each point there holds its neighbours at its own height less the slope times
   the distance, over all connected ways, also through the bridge to its other
   end. The highest such line wins.
   What a deck needs over a street (`clear`,
   [`bridge-clearance.ts`](bridge-clearance.ts.md)) is a reason too, from the
   deck's own nodes.
2. **A bridge's end** is held at that height or the ground's, the higher.
3. **A way on land** follows the line until it meets the ground. Ways that share
   a node share its height; a way that only passes below is not touched.
4. **Under it stand walls**: along each side that has no other way of the ramp
   beside it, and across the ends. Gaps to a way beside it are closed like those
   of a bridge ([`bridge-surfaces.ts`](bridge-surfaces.ts.md)).
5. **The slopes**, metres lost per metre:
   - railway, light rail, subway: 0.04
   - tram: 0.08
   - roads: 0.15
   - footways, paths, cycleways, bridleways: 0.25
   - A funicular, a rack railway (`rack`), a monorail and stairs say nothing and
     are not raised.

## Invariants & assumptions

- **Never under the ground**, and nothing is raised far from a bridge: where a
  way does not rise, its edges follow the ground. As level as its middle, a
  street on a slope would hang in the air along its lower edge.
- The result does not depend on the order of the features, nor on which cell
  asks, as long as it knows the ways `waysAtBridges` and `bridgeWaysBeyond`
  give, but for one rare case in the
  [follow-up](../../docs/2026-12-27-0044-bridge-deck-leftovers-followup.md).
- Unknown ground gives no reason and gets no ramp.

## How the numbers were chosen

Measured on stored map data and heights of Cologne, Budapest, Hamburg, London,
New York, Tokyo, Heidelberg and Prague.

- **Tracks, 4 %**: the most the German railway building rules allow on branch
  lines ([EBO, section 7](https://www.gesetze-im-internet.de/ebo/__7.html); 1.25 % on
  main lines). 2.5, 4 and 6 % raise nearly the same bridge ends: in Cologne 113,
  110 and 104 by more than 1 m. Only the length of the ramps follows the limit:
  5.3, 3.1 and 2.4 km of track.
- **Trams, 8 %**: Trieste's; Sheffield has 10 %, Lisbon 13.8 %
  ([list of the steepest](https://en.wikipedia.org/wiki/List_of_steepest_gradients_on_adhesion_railways)).
- **Roads, 15 %**: the normal maximum for local streets in the
  [Los Angeles street design manual](https://completestreetdesignmanual.engineering.lacity.gov).
  **This limit flips the result.** At 8 % hill streets are taken for errors and
  raise footways by up to 17 m in Prague, 9 to 10 m in Hamburg and Heidelberg; at
  12 % still up to 6 m; at 15 % most stay under 3 m; at 30 % hardly a road rises.
- **Paths, 25 %**: from the same sweep, without a source. Lower limits raise
  paths on hillsides.
- **The reach of a reason, 20 m**: 10 m loses half of Cologne's track ends raised
  by more than 2 m (78 to 41); 40 m raises more that is only a hill (a
  kilometre of footway in Prague). 80 m changes little for tracks.
- **The reach of a ramp, 120 m**: a track comes down 4.5 m over a street in
  113 m. Without a street under the bridge the farthest raised node is at 51 m.
- **Joining the ends of all bridges side by side** was tried and dropped: it
  raised 800 m of track in Hamburg in place of 110 m. Only ends with a road in
  the pair are joined ([`bridge-ends.ts`](bridge-ends.ts.md)): that raises no
  more track there.
- What it does: in Cologne 104 of 155 track ends rise by more than 1 m, by 5.5 m
  at most, and the largest loss of a track in the first 30 m behind a bridge
  falls from 2.6 to 1.2 m, in Tokyo from 1.7 to 1.2 m.
  Drops of roads and paths hardly change: they are within what such a way can.

## Examples

```ts
const { leastAt, ramps } = rampsAt(ends, ways, isBridgeWay, ground, [], []);
```

`withBridgeDecks` does this itself and answers with `heightFor` and `wallsFor`.

## Tests

`bridge-ramps.test.ts`: a track that keeps its slope behind a bridge, a hollow,
two bridges close together, a crossing way and a passing one, the walls and the
gaps, a funicular and a monorail, a steep hill farther off, a way on a
slope whose edges stay on the ground, two cells, a chain of bridges, beds that lie
over the surface, and a property test: the same in any order, with branches.
