# `src/mesh/tower-passages.ts`

## Purpose

Lets the roads and tracks of a bridge run through the bridge's towers. The map
draws such a tower as one outline with a height and has no tag for its openings,
so it was a slab across the road. The road is mapped too, and it goes through.

## Public API

Inside `mesh/` only.

- `towerPassages(features, { frame, groundHeightM?, heightFor? }) -> PassageOf`
  - `PassageOf` is a function `(feature, rings, { baseM, eaveM, reliefM })`: the
    [`Passage`](passage-walls.ts.md) of one polygon, or undefined when it is
    solid. The heights are those of the drawn walls; `reliefM` is the part of
    them that only reaches down a slope.
  - A tower is a feature whose `bridge:support` is `pylon`, `pier`, `lift_pier` or
    `yes`. An abutment holds the bridge's end from behind and stays solid.

No error modes. Without `heightFor` (`withBridgeDecks`) every tower is solid.

## The rule

- **Only what goes in and comes out again** opens a tower: a way with a `bridge`
  tag, or two that meet inside. One that ends in it or passes beside it does not.
- **The tower rises at least 7 m over the deck**, and does not start more than 3 m
  over it: a crosspiece between two mapped legs stays whole.
- **All openings are parallel**, in the mean direction of the ways; one at more
  than 30 degrees to it gets none.
- **An opening is as wide as its road** and half a metre more on each side. Two
  with less than 2 m between them are one. A leg of 1.5 m stays on each side.
- **From half a metre under the lowest deck** up to 80 % of the height over it, with
  2 m of masonry or more above. A tower with two decks is open from the lower one.

## Invariants & assumptions

- The result does not depend on the order of the features or on which way a road
  is drawn.
- The bridge ways are read once, and only when a tower asks.
- **The values, each swept over nine towers in New York, Lisbon and Budapest**
  (heights over level ground 8 m above the water):
  - rise over the deck 7 and 12 m: the same towers. 5 m would also cut the low
    piers under the Golden Gate Bridge's legs.
  - masonry between two openings 1, 2, 4 m: at 1 m three towers get a second
    opening between lanes, at 4 m the footway of one joins its road. The Brooklyn
    Bridge has two openings at each.
  - room beside the road 0, 0.5, 1 m: the same two changes, at 0 and at 1 m.
  - The share of 80 % is a look: the towers of the Brooklyn Bridge are open to
    about 83 %.
- The openings are straight and flat on top. The map does not tell a pointed arch.
- A tower with no mapped height is drawn low, and stays solid.
- The obstacle index still takes the tower's whole plan as solid on the ground,
  where it is.

## Example

```ts
const passages = towerPassages(features, withBridgeDecks(ground, features));
const passage = passages(tower, rings, {
  baseM: 0,
  eaveM: 83,
  reliefM: 0,
});
```

## Tests

- `tower-passages.test.ts` - through the whole build of a building: open from
  face to face, closed under the deck and above, one opening per road, lanes side
  by side, a road as wide as the tower, a road in two ways, a railway, all the
  cases that stay as they were, a low pier on a steep bank, and for buttressed
  plans in any direction that exactly the passage is taken out of the volume.
