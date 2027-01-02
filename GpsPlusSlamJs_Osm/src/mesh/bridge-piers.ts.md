# `src/mesh/bridge-piers.ts`

## Purpose

Finds the piers that a bridge's mapped outline shows. A mapper who draws a
`man_made=bridge` area as seen from above draws the noses of the piers too:
short bumps on both sides, one facing the other. Drawn at the height of the deck
and with nothing under them, they hang over the river.

## Public API

Inside `mesh/` only.

- `piersOf(outline) -> OutlinePier[]` - the piers of one outer ring in metres,
  closed or not, either way round. Each has its plan (`corners`,
  counter-clockwise), its `middle`, the unit vector `along` the bridge, and its
  size `alongM` and `acrossM`, from tip to tip.

No error modes: a ring of nothing has no piers.

## The rule

- **A nose** leaves the edge of the bridge at a corner, by more than 20 degrees,
  stands out by 0.8 to 15 m, and is back on the edge within 20 m, where the edge
  goes on in the same direction.
- **A pier** is two noses that face each other: at most 6 m apart along the bridge
  and 60 m across it. One nose alone is a stair, a bay or a landing stage.
- Each nose belongs to one pier, the one with the least distance along.
- The plan goes straight from nose to nose under the deck.

## Invariants & assumptions

- The result does not depend on where the ring begins, on its direction or on how
  the bridge lies.
- **The edge may be drawn by hand**: a corner counts as on it up to 0.3 m, and
  0.08 m more per metre along (a bend of 4.6 degrees). A shoulder on a nose can be
  that near too, but the line turns off again there.
- A bay for benches on both sides of a bridge looks the same. Over water such bays
  stand on the piers (Pont Neuf in Paris).

## How the numbers were chosen

Counted over the outlines of 19 map cells (Prague, Paris, Rome, Budapest,
Heidelberg, New York, London, Sydney and others), piers over water and over land:

- **Least nose** 0.5, 0.8, 1.5 and 2 m: 56 and 27, 54 and 25, 49 and 19, 43 and 16.
  The old bridge in Heidelberg has noses of 1 m.
- **Most apart along** 3, 6 and 10 m: 49 and 24, 54 and 25, 54 and 25. Two bridges in
  Paris cross at an angle, with noses 4 m apart.

Cost: 0 to 2 ms for a map cell.

## Examples

```ts
piersOf(ring).map(({ middle, alongM, acrossM }) => [middle, alongM, acrossM]);
```

## Tests

`bridge-piers.test.ts`: two noses, one alone, a skew bridge, a widening, a shallow and
a far bump, shoulders and a corner on the edge before the nose, five in a row, an
empty ring. A property: the ring turned, reversed, closed or begun elsewhere.
