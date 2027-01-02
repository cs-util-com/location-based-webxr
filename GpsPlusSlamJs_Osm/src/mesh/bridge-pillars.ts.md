# `src/mesh/bridge-pillars.ts`

## Purpose

The pillars under high bridges, and the piers that a mapped outline shows. The
pillars are invented: the map names 14 in a cell of
Paris, 4 in Porto and 0 to 3 in other cities, and without any a motorway hangs in
the air like a plank.

## Public API

Inside `mesh/` only.

- `buildBridgePillars(features, ground, beyond?)` - one mesh per bridge way, and
  one per mapped outline that shows its piers, for the bridges that `ground` has settled
  ([`bridge-decks.ts`](bridge-decks.ts.md)). `beyond` holds what other map cells
  have under them (`CityOptions.streets`). Sides only: top and foot are hidden.
  Each also names the pillars that stand in open water (`inWater`), for their wakes.

No error modes. Without heights there are no bridges and so no pillars.

## Invariants & assumptions

- **A box every 30 m where there are 4 m of air or more**, 1.2 m along the
  bridge and half the way's width across. The way's length is cut into equal
  parts with one in the middle of each, so a bridge of many short ways keeps the
  distance.
- **Under a high bridge they stand twice its height apart.** Every 30 m under a
  deck of 60 m would be a comb.
- **Never on** a road, a path or a track at least 2 m under the deck, in a house or
  on a lower bridge: it steps aside by up to 12 m along the bridge, the shortest
  way first, or is left out. Tested with its whole foot, exactly: 0.5 m stay free
  between it and the edge of a way, and no wall of a house meets it. Places in the foot
  that are asked one by one miss a street along a wide deck, a house's corner and a
  narrow house. In 40 map cells of 40 cities, on real heights, none of 9,246 pillars
  stands in a house or on a way. With the middle and two sides asked, 66 of 9,135 stood
  in a house; with corners, front and back, 2 of 9,247 on a way; with nothing asked,
  1,257 and 3,127 of 11,821. The time per cell is the same.
- **The ways of one bridge share their rows.** A pillar moves to the nearest one
  that stands under a way within 40 m beside it. Where that is so close that they
  would touch, as under a roadway and its footpath, one is enough. The ways are
  taken by key, so the result does not depend on the order of the features. Two map cells can disagree where only one has the other way.
- None where the way's own `bridge:structure` says suspension, cable-stayed or arch.
- **The piers of a mapped outline are built in their own shape**
  ([`bridge-piers.ts`](bridge-piers.ts.md)), from 0.5 m under the lowest ground to
  just under the plate of the outline, also under an arch or a suspension bridge: the
  noses are there, and without a pier they hang in the air.
  - From 1 m of air, and only where the deck's height over every corner is known.
  - None on a road, a path, a track or a lower bridge, and on land none in a house. Over
    water a house is not in the way, for it stands on the bridge; only a building that is
    mapped as the support (`bridge:support`) is, and stands there itself.
  - A mapped support inside such a pier gets no pillar of its own.
- **In open water only on evidence.** Piers in a river are few and large; a dense row
  of posts under a bridge that crosses in one leap is worse than none. In this order:
  - Mapped supports (`bridge:support` of `pier`, `pylon`, `lift_pier`, `yes`) in the
    same stretch of water, or a pier of the outline the way lies in: a pillar on
    each support, and no other.
  - The structure, of the way or of the mapped outline it lies in: none for the three
    kinds above, the usual rows for `beam`, `viaduct` and `trestle`.
  - Else the usual rows where the way over the water is at most 60 m
    ([`water-crossings.ts`](water-crossings.ts.md)).
- **On land nothing depends on that:** a row that is left out still holds its place, so
  its neighbours stand where they would, and none steps from the river to the bank.
- **The 60 m,** swept from 0 to 250 m over nine cities (map data of 2026-12-23, bridges
  without a mapped structure): from 40 to 100 m the pillars in the water stay nearly the
  same (Hamburg 38 to 43, Amsterdam 67 to 71, Paris 58, Bern 4 to 6). At 150 m
  one of the great bridges over the Seine gets a comb.
- **The heights show no pier.** Of 40 mapped piers and pylons under decks in nine cities,
  26 stand where levelling the water takes nothing off the raw height grid (a height
  every 12 m), and at the others the whole deck is smeared into it.
- In the water before and after: New York 73 to 0, Porto 19 to 0, Budapest 34 to 0, Prague
  70 to 0, Sydney 75 to 11, Cologne 289 to 86, Paris 132 to 58, Bern 25 to 6, Vienna 37
  to 29, Hamburg 67 to 41, Amsterdam 73 to 67, London 17 to 17. On land no change.
- **The piers of the outlines** in the water of a map cell: Prague 20, Paris 14, Rome 7,
  Heidelberg 3, New York 1, at 14 to 50 triangles each (450 in Prague's cell, 294 in
  Paris's), in the same meshes, so no draw call. The land there was made flat for the count.
- Cost: 36 to 568 pillars of 8 triangles in one map cell (Rome, Cologne), in the
  meshes of the roads, so no draw call; 0.1 s in Node on a server CPU.

## Examples

```ts
const pillars = buildBridgePillars(features, withBridgeDecks(ground, features));
```

## Tests

`bridge-pillars.test.ts`: the distance and size, which stand in water, a high and a low bridge, the
structures without any, long and short ways over water with the 60 m between them, mapped piers, one at the last node of a deck cut anywhere, the outline's
structure, ground that is not known, a street, a track and a lower bridge in the way, no room
at all, two roadways in one row, and the order of the features. A property: every pillar
lies on its deck, and a deck cut into any pieces has the pillars of the uncut one. Another: wherever the
place lies, they step aside from a street and from a house under one edge. A house at their
front or back only, the corner of one in their side, and a narrow one or a street between
the corners under a wide deck. A pier where
the deck has two nodes on one spot keeps its pillar. The piers of an outline: from the
water to the deck and facing outwards, the only ones in their water, with their wakes,
not on a street, not without a deck, not in a mapped tower, once where the map names them.
