# walked-way.ts

## Purpose

How far somebody is in their steps at any moment of a take, from the way they went. It is worked out once, so a take that is wound back shows the same steps.

## Public API

- `walkedWay(placeAt, lengthS, { sizeM, halfStep }) -> (t) => Steps`: `placeAt(t)` is where the feet are, in metres, and where the figure looks. `Steps` has `strides`, how many times both legs have stepped, and `share`, how much of a walk the legs show. A `t` before or after the take gives its beginning or end. `halfStep` 0: it never walks. Nothing throws.
- `MOST_STEPS_A_SECOND`: 4.

## Invariants & assumptions

- Only the way along the look counts, and backwards it counts down. Who goes aside slides.
- The legs begin above 0.1 heights a second and stop below 0.05, over a mean of 0.3 s: a hand that trembles makes no step. They fade in over 0.2 s and out over 0.35 s.
- Each stretch of a walk begins and ends with one foot beside the other. To end so, its steps are all a little longer or shorter than the way asks: at most a quarter of a stride in all. With an extra last step instead, the foot on the ground slid by up to 29 cm at each stop.
- With at most 3 steps a second a figure with short legs (half a step of 0.105 of its height) slid by 7 cm a step at 1 m/s, with 4 by 4 cm. With 4.5 only a faster one gains. A calmer look would ask for 3, and for slower ways.
- `lengthS` and what `placeAt` gives are trusted.

## Tests

`walked-way.test.ts`.
