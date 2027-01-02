# furniture-layout.ts

## Purpose

Where the objects at mapped nodes stand and which way they face, decided
together. The POI markers (`poi.ts`) and the street furniture
(`street-furniture.ts`) both ask here, so a bench or a bin drawn by either is the
same.

1. Every object gets its direction: the mapped one, else
   [`facing.ts`](facing.ts.md), else one from its id.
2. A bin that would stand before a bench or behind it goes to the bench's side.

## Public API

Inside `mesh/`, but for the reach.

- `layoutFurniture(items, features, frame) -> Placed[]` - one per item, in order.
  - `items`: `{ feature, kind, position, mappedYaw? }`. **Every bench and bin among
    the features has to be there**, also those the caller does not draw.
  - `Placed`: `{ position, at, isMoved, yaw }`; `at` is the position on the earth,
    for the height of the ground there.
- `LAYOUT_REACH_M` (25): how far around an object the map can change its place or
  direction, the sum of the reaches along the longest chain (24.8 m) in whole metres.
  Raising a reach raises it. Exported from the package for a caller that builds cell by cell.

No error modes.

## Where a bin goes

- **Which:** a bin within 3 m before or behind the nearest such bench and less than
  1.2 m from its middle line. All others stay, those far from any bench too.
- **Where to:** 1.2 m beside the middle of the bench (the bench is 1.6 m wide, the bin
  0.6 m), at most 0.35 m before or behind it. The nearer side first, then the other.
- **Only where it can go:** nothing solid, no water and no path between its place and
  the new one; there 0.5 m from walls, houses and water, 0.75 m from the middle of a
  path, 0.6 m from every other mapped object, and not before or behind another
  bench. Otherwise it stays where it was mapped.
- **Never more than 3 m.** Bins stand that close to their bench: of those within 3 m
  of a bench with a mapped direction 96 % are beside it, to 4 m 88 %, to 7 m 77 %.

Over the 85 middle cells of 81 cities: 410 of 20,628 bins move, half of them less than
0.5 m, one in ten more than 2.1 m. Bins before or behind a bench went from 719 to 81;
most of that is the bench that turns, not the bin that moves.

## Invariants & assumptions

- A mapped direction is never changed, and nothing but a bin moves.
- **The same for everyone.** A move is decided from mapped places only, never from
  where another bin went. Two bins that want one place: the lower id has it and the
  other stays, even if a third keeps the first from going. So nothing further than
  `LAYOUT_REACH_M` matters, nor the order of the features.
- That holds where the features are complete that far around the object. At the edge
  of a map cell they are not: a caller that builds cell by cell takes such an object
  from the cell that reaches furthest beyond it (OsmDemo's `worker/edge-markers.ts`).

## Tests

`furniture-layout.test.ts`: both sides, what stays, what is in the way (beside
the place and on the way to it), the reach, two bins for one
place, both layers alike. `furniture-layout.property.test.ts`: mapped directions stay,
only bins move, a moved bin is clear of walls and paths, the same in any order and with
anything further off.
