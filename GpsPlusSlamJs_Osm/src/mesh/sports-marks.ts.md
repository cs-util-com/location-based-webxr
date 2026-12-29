# `sports-marks.ts`

## Purpose

White lines, goals, nets and hoops on mapped football, tennis and basketball
grounds, in each ground's own direction and size.

## Public API

- `addSportsMarks(out, features, { frame, groundHeightM?, box, line }) -> number`:
  adds them to a `NearDetailBuilder`, answers how many grounds it drew.
- `fitRect(ring) -> FittedRect | undefined`: the rectangle along one of the ring's
  edges that the ring fills best. Edges that fit equally well (within a millionth)
  give the first one, so the direction does not hang on where the scene's origin is.

## Invariants & assumptions

- Only a ground that fills 88 % of its rectangle gets lines; an odd shape, another
  sport, a ground in a hall or on a roof keeps its colour alone.
- Football is scaled to the ground, tennis and basketball have their real size and
  shrink only where they do not fit (to 75 % and 55 %, else nothing is drawn).
- Several tennis courts mapped as one ground are drawn side by side, one per 14.5 m.
- A list in `sport` is drawn as its first sport that has lines here.
- Lines lie 5 cm over the ground, cut every 4 m, and are seen up to 180 m.

## Tests

`sports-marks.test.ts`: the fitted rectangle, lines inside the ground at every size,
tennis courts side by side, what gets none, the slope.
