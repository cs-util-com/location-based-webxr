# `houses/house-map.ts`

## Purpose

Says for a small cell whether it lies outside, in a house, or in a house whose
area may be used all the same. There is one answer for every app, so that a
chest, an enemy and a quest keep to the same rule. Entry point `osm-h3/houses`.

## Public API

- `createHouseMap({ index, table }): HouseMap`: the houses of the map tiles an
  `AffordanceIndex` holds. `table` is the rule table the index rates by.
- `groundAt(cell, purpose?)`, for the middle of a cell of level 13:
  - `"outside"`: in no house.
  - `"house"`: in a house. Nothing is placed here.
  - `"usableHouse"`: in a house, but the area of this purpose lies in it. Use it
    only where nothing fits outside in the same hexagon of level 10.
  - `undefined`: the map there is not known yet.
  - `purpose` is a column of the table. Without one no house is usable, and less
    map is needed.
  - Throws `RangeError` for a cell of another level.
- `isInHouse({ lat, lng }, purpose?)`: `true` when the point lies in a house,
  `false` when not, `undefined` while the map there is not known. With a purpose a
  house that may be used for it at the point's own cell does not count. A cell can
  lie half in a house, so whoever moves a point within a cell asks here.
- `takeMissingTiles()`: the tiles that answers of `undefined` waited for since
  the last call, sorted, without those that have come since. A certain answer
  names none, even when the walk over its area touched missing map.

## Invariants & assumptions

- **An area** is all cells of level 13 above the threshold of its purpose that
  hang together, 2 of them at least.
- **It may be used when 7 tenths of its ground lie in the house** the cell stands
  in. One house is an outline with all its parts (`houses-near.ts.md`), so an
  area spread over two houses is measured against each of them alone.
- Ground is counted by 96 points per cell, spread evenly. Whole numbers come out
  alike in any order, a sum of areas does not.
- **An answer never changes** while the tiles it was given for stay the same:
  tiles that come later add answers and change none. Tiles handed in again with
  other contents need a new house map.
- **A large area needs no more map.** No more of an area can lie in a house than
  the house has ground. So once the known part is larger than that ground
  divided by 0.7, the answer is no for certain. Only a small area that touches
  missing map stays `undefined`. There is no early yes: the rest can lie outside.
- The threshold is the only thing that says where an area ends. The size of an
  area and its score decide nothing here, and neither is hidden from an app that
  wants to choose by them.
- Not made for buildings on 180 degrees or around a pole.

## Examples

With `osm-h3/allocate` it goes into the facts as it is:

```ts
const houses = createHouseMap({ index, table });
const answer = findSpots(setup, field, { ratingOf, houses });
if (!answer.known && answer.unknownHouses) {
  await bringTiles(houses.takeMissingTiles());
}
```

An app with its own way of choosing has cells of level 13, a purpose and a score
for each of them. It asks for the ground and keeps the score as it is:

```ts
import { createHouseMap, type HouseMap } from "osm-h3/houses";

interface Candidate {
  readonly cell: string; // level 13
  readonly purpose: string; // a column of the table
  readonly score: number; // handed on, never read here
}

/** The candidates of ONE hexagon of level 10, or undefined: ask again later. */
function allowedIn(
  houses: HouseMap,
  candidates: readonly Candidate[],
): readonly Candidate[] | undefined {
  // Outside first and without a purpose: that needs the least map.
  const plain = candidates.map(({ cell }) => houses.groundAt(cell));
  if (plain.includes(undefined)) return undefined;
  const outside = candidates.filter((_, i) => plain[i] === "outside");
  if (outside.length > 0) return outside;

  const inside = candidates.map(({ cell, purpose }) =>
    houses.groundAt(cell, purpose),
  );
  if (inside.includes(undefined)) return undefined;
  return candidates.filter((_, i) => inside[i] === "usableHouse");
}
```

- One house map per index, kept as long as the index: it remembers. Every store of
  answers has a limit and forgets the oldest ones first.
- On `undefined` place nothing in that hexagon, fetch `takeMissingTiles()`, hand
  the tiles to `index.acceptTile` and ask again.
- An app that lets nobody indoors leaves out the second half.
- An app that shifts the place within its cell asks `isInHouse` for the point, and
  for one in a usable house with the purpose too.
- To draw among them as `osm-h3/allocate` does, give each candidate
  `Math.floor(Math.sqrt(Math.max(1, Math.round(Math.round(score * 1e8) / 1e6))))` lots (`spot.ts`).

## Tests

- `house-map.test.ts`: yards, areas in one and in two houses, parts, roofs, the
  limit of 7 tenths, single cells, points, a house that is gone in the higher tile, missing tiles, the early no, no early yes.
- `house-map.property.test.ts`: places of a whole small town with map objects in
  another order and with tiles coming in another order. None moves.
