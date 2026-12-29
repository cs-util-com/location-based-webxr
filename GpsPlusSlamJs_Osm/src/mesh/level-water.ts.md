# `mesh/level-water.ts`

## Purpose

Levels the terrain under open water. The height data holds larger bridges as
part of the ground and smears the banks into the river, so the Douro climbed a
hill of 50 m under its bridges, and each bridge climbed over that hill.

## Public API

- `openWaterAmong(features): OsmFeature[]` - the areas the ground tint paints as
  water (`groundClassOf`) that lie at the surface (`isBelowSurface`), and the
  coast lines of the open sea.
- `levelledByAmong(features): OsmFeature[]` - what a leveller reads: that water, and
  the ways of the bridges.
- `createLevelWater(): LevelWater` - makes a leveller,
  `(grid, frame, water, cells) => grid`, `cells` being the H3 cells of the map the
  water came from:
  - Posts in the water come back lower or as they were, those on land as
    they were, but for the feet of bridges right beside the water (below). Everything else of the grid, `datum` too, stays.
  - THE SAME OBJECT comes back when no height changes. The grid handed in is
    never written to: hand in the raw one every time.
  - It remembers the water and the cells it has marked. New water, new cells, new heights and a grid that
    lies elsewhere can come in any order, and the result depends only on what
    came, not on when. The same grid with no new water returns its last result.

No error modes: a grid without data comes back as it is, and an area whose
geometry gives no polygon is skipped.

## Invariants & assumptions

- **No level per river.** A river falls along its way and drops at weirs. A
  height gives way only where the water within 180 m on both sides along it is
  lower: each post takes the lowest height within reach, then the highest of
  those within reach (a grey opening). A slope and a step stay as they are.
- **The ground at a bridge's end stays.** The four posts around each end that no other
  way of the bridge shares get their own height back after the levelling, which passes
  through them: taken as land from the start, the ends on both banks dammed a canal two
  or three posts wide, and the water behind them stayed up to 13 m too high. Many a bridge is mapped to the edge of the
  water or beyond it: of 4,846 ends in 15 map cells 1,261 sank by more than 0.3 m, 517
  by more than 1 m and 67 by more than 3 m, and street, tracks and deck dived with
  them. Now none moves. A small mound at the abutment stays in the water.
- **The upper end of a river is the exception:** its last 180 m take the lowest
  height within reach, as nothing above them holds them up. A pond on a slope
  becomes level that way, at its lowest height.
- **A bridge's foot on the bank goes too.** The heights hold a bridge over land as
  well, and from its last post there the ground fell to the water within 12 m: at
  Porto a face of 40 m that the painted water climbed. A land post beside the
  water is lowered when it stands in a peak at most two posts (24 m) wide and at
  least 8 m over what lies around it, in the fine part of the grid only, and when a
  bridge is within 30 m: without one it is a rock. Asked everywhere, 8 posts of rock at the coast of
  Rio de Janeiro lost up to 19 m, and 16 posts in Hamburg and 4 in Paris up to 13 m.
  - Measured on 11 city cells: at Porto 5 posts move, all within 25 m of a bridge
    (from 19 to 52 m down to 8 to 11 m), and no face over 15 m is left at a
    bridge. In Bern, Cologne, Amsterdam, Rome, Venice, Lisbon, Munich, New York,
    Rio de Janeiro and Nairobi none does, so no quay moves.
  - Swept: at 6 m one rock at a lake in New York goes, at 4 m also banks at Porto
    and New York. Peaks up to 48 m wide take banks of 13 m with them.
  - A post is asked only beside the water: farther in the ridge of the bridge
    stays, on land.
- **Where a bridge ends its foot stays:** the street begins on it. Only a bridge that
  goes on over land loses the posts beside the water.
- **But not where a higher bridge passes over that end** (a larger `layer`, within 12 m;
  a bridge without a `layer` counts as 1): the heights there may hold the upper deck. At
  Porto the lower of two decks ended on the upper one, 40 m up, and street and water
  climbed that cone. Such a post takes the height of the ground beside it when it
  stands in a peak of up to four posts (48 m) and at least 8 m over it. That is asked of
  the raw heights, so a quay or a cliff is no peak.
  - Measured on 22 city cells: at Porto 8 posts move, from 16 to 42 m down to 0 to 20 m,
    the height of the bank there. In no other city does one, though 156 more ends
    in 13 of them lie under a higher bridge.
  - In Luxembourg, measured apart from those, 6 to 8 posts move, from 256 to 272 m down to
    244 to 251 m: a ridge that followed the railway viaducts across the valley.
  - Swept: 6 to 36 m to the higher bridge give the same posts. Peaks of up to two posts
    leave half of the cone, up to six posts change nothing more.
  - The water's own height instead would be wrong: an end in Hamburg then lies 6 m
    under its street.
- **The sea counts only inside a held map cell.** Beyond them `seaMask` takes the
  side of the nearest coast, a guess that is harmless for paint. Here it cut real
  hills off: in Rio de Janeiro 3.4 km² outside its seven cells sank by more than 3 m,
  a hill of 140 m to 38 m, and 8.8 km² with only the first cell; now none. A mapped
  water area is no guess and counts wherever it reaches.
- **The reach goes through the water.** Two waters that do not touch, on the two
  sides of a lock or a dam, keep their levels.
- **180 m** was swept from 60 to 240 m on six cities. The middle height of the
  posts under Hamburg's bridges is 2.3, 1.4, 0.1 and 0.0 m at 60, 120, 180 and
  240 m (3.6 m raw); 95 of 100 posts under New York's reach the river at 120 m;
  Porto, Paris, Prague and Cologne hardly change beyond 60 m. More reach costs
  time and lowers more of a river's upper end.
- **The reach is in metres** also in the coarse outer ring of a grid, whose posts
  stand 48 m apart: a step there is taken in every fourth round only.
- **A height below -30 m is no water level** and does not count. It is an error of the
  source, or the real bed of the sea: one source (Terrarium) holds that, as under the
  whole strait of the Golden Gate. Such posts stay as they are, deep below the water
  that is painted over them. The same source holds pits down to -1,089 m in New York's rivers. Between two pits,
  and at a river's end, all the water sank to them: 223 posts below -30 m became 613,
  now they stay 223. The Caspian Sea lies at -28 m. The few lower waters (the Dead Sea,
  the Salton Sea) are not levelled.
- A water narrower than the 12 m between two posts is levelled only where a post
  falls into it. A street beside the water keeps its post, so the last 12 m of
  bank slope down to the water.
- Only posts near a change of height are worked on, since most of the sea is
  level already.
- Cost with the seven map cells of a city in Node on a server CPU: 60 to 280 ms
  per new water; 0.5 s the first time in Stockholm, whose lake has 100,000
  points.

## Examples

```ts
const levels = createLevelWater();
const field = heightfieldFrom(
  levels(raw, frame, levelledByAmong(features), cells),
);
```

## Tests

`level-water.test.ts` - a hump, a bridge's foot against a wide one, a mound and a cliff,
a cross slope, a falling river with a weir, a pond, pits in the heights, a lock, the two
ends of a bridge, a canal two posts wide under two bridges, an end under a higher bridge, the coarse posts, the sea with and without its
map cell, a window away from the frame's origin, the unchanged grid,
the coarse ring, every order of arrival, and a property: no post rises, no land
moves but high narrow banks, and a second pass changes nothing.
