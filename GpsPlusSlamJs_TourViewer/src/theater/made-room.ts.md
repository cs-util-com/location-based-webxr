# made-room.ts

## Purpose

A room without a phone: floor, chair, table, wall, and a hole in the mesh of the floor.

## Public API

- `madeRoom() -> Triangles`; `boxesOf(boxes)` - triangles of closed boxes, for tests.
- `CHAIR`, `TABLE`, `HOLE` - where they are, metres.

## Invariants & assumptions

- The chair is a block, as from a phone that never saw below it. The table is only its top, so a figure goes under it.
- Cleaner than a mesh from depth: what rests on it alone may fail on a phone. `puppet-walk.test.ts` has a mesh made of depth for that.

## Tests

`room-mesh.test.ts`, `puppet-walk.test.ts`.
