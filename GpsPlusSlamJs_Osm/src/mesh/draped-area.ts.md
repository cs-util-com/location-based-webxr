# `src/mesh/draped-area.ts`

## Purpose

The upper side of an outline whose sides bend with the ground.
[`triangulate`](triangulate.ts.md) sees an outline from above and knows nothing of
heights. Along a wall 200 m long it joined corners at both ends, straight over a bend
of the ground between them: with ground that is flat for 100 m and then climbs, the
top of a 10 m wall stood 35 m over it.

## Public API

Inside `mesh/` only.

- `drapeArea(rings) -> { vertices, indices, forcedEars }` - a `TriangulationResult`.
  - `rings`: the outline, then each hole, as a list of sides. A side is the points
    from one corner to the next, both included, with the bends between them.
  - `vertices` are the very objects given, so a caller can keep heights on them. A
    corner is the first point of its side.
  - Triangles are counter-clockwise.

No error modes: an outline without an area gives no triangles.

## The rule

1. The outline is triangulated by its real corners alone. A point less than 1 mm off
   the line past it is none, also when the map has it as a corner.
2. Each bend is put on its side, which divides the triangle there.
3. Edges are turned to the other diagonal of their two triangles until the angles that
   face each edge are 180 degrees together at most (the rule of Delaunay). In a strip
   that joins each point to those across from it.

## Invariants & assumptions

- **No triangle more than `triangulate` would give** for the same points.
- **Every bend is a corner of the triangles.** Handed to `triangulate`, bends on a
  slanted side are on one line only up to rounding; some became an ear without an
  area, which it drops, and the bend with it.
- **No point is added inside.** Across an area the top is straight between its sides,
  so it leaves the ground where that bends within the width. The caller's areas are at
  most 6 m wide on average, and the terrain has a height every 12 m.
- An outline that crosses itself (`forcedEars` above 0) is left as `triangulate`
  gives it.

## How the way was chosen

Walls mapped by their outline on stored map data and heights of Prague (16), Lisbon
(8), Istanbul (1), Seoul (1) and Rome (2), the height of their top at 91 points of each
triangle:

- **Before:** up to 2.1, 2.9, 1.5, 0.9 and 0.3 m wrong. **Now** at most 0.36 m, near the
  0.3 m that a side may leave the ground.
- **Cost:** 11 triangles more in Prague (of 75,367 in all barriers), 6 in Lisbon, 2 in
  Istanbul: the bends that were lost. About 1.4 ms more for all outlined walls of
  Prague, of about 200 ms for its barriers.
- **Points added inside** where an edge still leaves the ground: tried, and none was
  added in any of these cities.

## Examples

```ts
const { vertices, indices } = drapeArea([
  [
    [a, bend, b], // the ground bends between a and b
    [b, c],
    [c, a],
  ],
]);
```

## Tests

`draped-area.test.ts`: a strip, a corner on a straight side and a hole use every bend
and have short edges only; an outline that crosses itself; one without an area.
`draped-area.property.test.ts`: for any outline, crossed ones too, the work ends and
the area stays. `sloped-walls.test.ts` and `sloped-walls.property.test.ts` check the
heights over the whole top of a wall.
