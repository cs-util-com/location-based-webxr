# `src/mesh/bridge-pillars.ts`

## Purpose

The pillars under high bridges. They are invented: the map names 14 in a cell of
Paris, 4 in Porto and 0 to 3 in other cities, and without any a motorway hangs in
the air like a plank.

## Public API

Inside `mesh/` only.

- `buildBridgePillars(features, ground, beyond?)` - one mesh per bridge way, for
  the bridges that `ground` has settled
  ([`bridge-decks.ts`](bridge-decks.ts.md)). `beyond` holds what other map cells
  have under them (`CityOptions.streets`). Sides only: top and foot are hidden.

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
  way first, or is left out.
- **The ways of one bridge share their rows.** A pillar moves to the nearest one
  that stands under a way within 40 m beside it. Where that is so close that they
  would touch, as under a roadway and its footpath, one is enough. The ways are
  taken by key, so the result does not depend on the order of the features. Two map cells can disagree where only one has the other way.
- None where `bridge:structure` says suspension, cable-stayed or arch. Most
  bridges of that kind have no such tag and get pillars.
- Water is no hindrance: a real pier stands there too.
- Cost: 36 to 568 pillars of 8 triangles in one map cell (Rome, Cologne), in the
  meshes of the roads, so no draw call; 0.1 s in Node on a server CPU.

## Examples

```ts
const pillars = buildBridgePillars(features, withBridgeDecks(ground, features));
```

## Tests

`bridge-pillars.test.ts`: the distance and size, a high and a low bridge, the
structures without any, a street, a track and a lower bridge in the way, no room
at all, two roadways in one row, and the order of the features.
