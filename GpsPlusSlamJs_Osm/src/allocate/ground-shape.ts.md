# `allocate/ground-shape.ts`

## Purpose

The plane geometry of a ground: its shape in each direction, its margin to
the border of a field, the small cells under it, and the distance between two
grounds. Everything is in metres.

## Public API

- `circleShape(radiusM)`, `outlineShape(outline)`: a ground in its
  directions, one for a circle and eight for an outline. `outlineShape` throws a
  `RangeError` for fewer than 3 corners or a corner that is no number. The point
  `0, 0` of an outline is where the place stands; it need not be the middle of
  the ground.
- `sidesOf(outline)`, `depthIn(sides, point)`: how deep a point lies inside of
  an outline without dents.
- `reachesTo(sides, ground)`, `marginIn(sides, reaches, at)`: the free metres
  between a ground and the nearest side. The reaches are computed once per
  direction, the margin once per try.
- `cellShapeOf(outline)`, `covers(ground, cell, at)`: whether a ground lies on
  a small cell.
- `groundDistance(a, b)`: metres from edge to edge, 0 when they meet.
- `radiusOf`, `moved`: small helpers.

## Invariants & assumptions

- A circle is exact, not an outline with many corners.
- A ground that reaches less than 1 cm into a small cell does not lie on it.
  Without that a ground along a straight row of cells would flip with the last
  bit of a number.
- An outline with more than 32 corners is taken as the box around it.
- A ground may have dents, a field and a small cell may not.
- `groundDistance` sees only edges. A ground wholly inside of another one gets
  the distance between their edges; two places never lie so, because each stays
  inside its own field.
- A turn by `d` degrees takes `x, y` to `x cos d + y sin d, y cos d - x sin d`.
  An app that already placed grounds in this way keeps its places.

## Examples

```ts
const sides = sidesOf(border);
const [north] = outlineShape(tent).turned;
marginIn(sides, reachesTo(sides, north), { x: 3, y: -8 }) >= 6;
```

## Tests

`ground-shape.test.ts`: the directions, circle and outline against counted
squares, the touching rule, distances, too many corners and what is refused.
