# `src/mesh/passage-walls.ts`

## Purpose

The walls of a volume with openings that run through it from face to face, for
the tower of a bridge ([`tower-passages.ts`](tower-passages.ts.md) says where).

## Public API

Inside `mesh/` only.

- `interface Passage` - `along` (unit vector), `strips` (`from` and `to`, metres to
  the left of a line through the origin), `floorM`, `topM`. All openings of one
  volume are parallel and lie between the same two heights.
- `addPassage(builder, rings, cap, baseM, eaveM, passage)` - adds the walls from
  `baseM` to `eaveM` in place of `addWalls`, without the part in the strips, and the
  openings' own sides, floor and ceiling. `cap` is the triangulated plan.
- `leftOf(along, p)`, `aheadOf(along, p)` - a point's place across and along.

## Invariants & assumptions

- The mesh stays closed wherever it was, whatever the plan: a side is drawn only
  where its line runs inside the rings, so buttresses and courtyards are right.
- Every face looks out of the masonry. Triangles are emitted reversed for the
  change of frame, as [`walls.ts`](walls.ts.md) does.
- The caller gives strips in rising order that do not touch, and
  `baseM <= floorM < topM <= eaveM`; nothing is checked here.
- The roof is not touched, and it comes after the walls as in every volume.

## Example

```ts
addPassage(builder, rings, triangulate(rings), 0, 83, {
  along: { x: 1, y: 0 },
  strips: [{ from: -5, to: 5 }],
  floorM: 40,
  topM: 74,
});
```

## Tests

- `tower-passages.test.ts` - the openings, their sides' direction, and the volume
  taken out of buttressed plans.
