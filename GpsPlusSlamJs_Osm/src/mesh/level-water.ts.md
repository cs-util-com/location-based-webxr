# `mesh/level-water.ts`

## Purpose

Levels the terrain under open water. The height data holds larger bridges as
part of the ground and smears the banks into the river, so the Douro climbed a
hill of 50 m under its bridges, and each bridge climbed over that hill.

## Public API

- `openWaterAmong(features): OsmFeature[]` - the areas the ground tint paints as
  water (`groundClassOf`) that lie at the surface (`isBelowSurface`), and the
  coast lines of the open sea.
- `createLevelWater(): LevelWater` - makes a leveller,
  `(grid, frame, water) => grid`:
  - Posts in the water come back lower or as they were, those on land as they
    were, but for the feet of bridges right beside the water (below). Everything else of the grid, `datum` too, stays.
  - THE SAME OBJECT comes back when no height changes. The grid handed in is
    never written to: hand in the raw one every time.
  - It remembers the water it has marked. New water, new heights and a grid that
    lies elsewhere can come in any order, and the result depends only on what
    came, not on when. The same grid with no new water returns its last result.

No error modes: a grid without data comes back as it is, and an area whose
geometry gives no polygon is skipped.

## Invariants & assumptions

- **No level per river.** A river falls along its way and drops at weirs. A
  height gives way only where the water within 180 m on both sides along it is
  lower: each post takes the lowest height within reach, then the highest of
  those within reach (a grey opening). A slope and a step stay as they are.
- **The upper end of a river is the exception:** its last 180 m take the lowest
  height within reach, as nothing above them holds them up. A pond on a slope
  becomes level that way, at its lowest height.
- **A bridge's foot on the bank goes too.** The heights hold a bridge over land as
  well, and from its last post there the ground fell to the water within 12 m: at
  Porto a face of 40 m that the painted water climbed. A land post beside the
  water is lowered when it stands in a peak at most two posts (24 m) wide and at
  least 8 m over what lies around it, in the fine part of the grid only.
  - Measured on 11 city cells: at Porto 5 posts move, all within 25 m of a bridge
    (from 19 to 52 m down to 8 to 11 m), and no face over 15 m is left at a
    bridge. In Bern, Cologne, Amsterdam, Rome, Venice, Lisbon, Munich, New York,
    Rio de Janeiro and Nairobi none does, so no quay moves.
  - Swept: at 6 m one rock at a lake in New York goes, at 4 m also banks at Porto
    and New York. Peaks up to 48 m wide take banks of 13 m with them.
  - A post is asked only beside the water: farther in the ridge of the bridge
    stays, on land.
- **The reach goes through the water.** Two waters that do not touch, on the two
  sides of a lock or a dam, keep their levels.
- **180 m** was swept from 60 to 240 m on six cities. The middle height of the
  posts under Hamburg's bridges is 2.3, 1.4, 0.1 and 0.0 m at 60, 120, 180 and
  240 m (3.6 m raw); 95 of 100 posts under New York's reach the river at 120 m;
  Porto, Paris, Prague and Cologne hardly change beyond 60 m. More reach costs
  time and lowers more of a river's upper end.
- **The reach is in metres** also in the coarse outer ring of a grid, whose posts
  stand 48 m apart: a step there is taken in every fourth round only.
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
const field = heightfieldFrom(levels(raw, frame, openWaterAmong(features)));
```

## Tests

`level-water.test.ts` - a hump, a bridge's foot against a wide one, a mound and a
cliff, a cross slope, a falling river with a weir, a
pond, a lock, the sea, a window away from the frame's origin, the unchanged grid,
the coarse ring, every order of arrival, and a property: no post rises, no land
moves but high narrow banks, and a second pass changes nothing.
