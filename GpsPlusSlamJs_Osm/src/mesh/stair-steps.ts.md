# `stair-steps.ts`

## Purpose

Steps on every mapped flight of stairs near the camera, a few stripes farther out.

## Public API

- `addStairSteps(out, features, options) -> number`: adds them to a
  `NearDetailBuilder`, answers how many flights. `options` are those of
  `buildRoads`, `box`, `roadLiftM` (the page's lift of its paths) and `colourOf`.
- `stepCount(tags, lengthM)`: `step_count` where it gives steps of 0.2 to 1.5 m,
  else the length divided by 0.33 m.
- `walkLine(points)`: the place and direction at a distance along a line.

## Invariants & assumptions

- **On the path that is drawn**, asked by `roadGroundIndex`, on bridges too. A tread
  is level along the path with the higher end of its piece and keeps the path's
  slope across it; a riser and two sides close it down to the path.
- **Flat ground has a dark edge instead of a riser** (under 4 cm): the heights are
  12 m apart, so a short flight can lie on a plane.
- Round a bend the steps fan out over the path's width.
- Steps are seen up to 120 m, the stripes on the path below them up to 320 m.
- A moving stair (`conveying`) gets none. One mapped wider than 100 m is as
  wide as its path is drawn, 2 m (`mapped-width.ts`).

## Tests

`stair-steps.test.ts`: the count, the walk along a line, treads on the path up, down,
over a crest and on a side slope, closed risers, flat ground, stripes,
an impossible width, the mark that they lie on a path.
