# room-mesh.ts

## Purpose

What a figure meets in the triangles of a room. Plain numbers, no three.js.

## Public API

- `createRoomMesh({ positions, indices }) -> Room`. A triangle with a corner that is no number, or without an area, is left out.
- `EMPTY_ROOM` - a place with no mesh.
- `Room`:
  - `topAt(x, z, reachY)` - the highest surface facing up, not above `reachY`; `null` where none is known.
  - `insideTop(point, farM)` - the top of what `point` is inside of.
  - `firstAbove(point, farM)` - the first surface above, whichever way it faces.
  - `wallBetween(from, to)` - which way the first wall between two points of one height faces.
  - `hasCeiling(x, z, fromY, toY)` - whether a surface facing down is there.

## Invariants & assumptions

- y is up, metres; corners go against the clock seen from outside. The framework's mesher does so (tested here).
- A side counts only from outside: whoever is inside something gets out.
- A surface that a phone saw from one side comes from the smooth mesher as a skin: a side up and a side down at the same height. `insideTop` does not take that for an inside.
- Read once per mesh: 39 000 triangles took about 7 ms on a desktop. A question reads one box of 0.15 m.

## Tests

`room-mesh.test.ts`: the made room, a floor without gaps, broken triangles, a mesh of the framework.
