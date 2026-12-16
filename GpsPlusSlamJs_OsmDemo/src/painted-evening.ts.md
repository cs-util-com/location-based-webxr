# `src/painted-evening.ts`

## Purpose

The range of sun heights over which the painted scheme's bright light hands
over to the usual evening light, and the link key that replaces it, so ranges
can be compared on a phone.

## Public API

- `PaintedEvening` - `{ highDeg, lowDeg }`, sun heights in degrees.
- `PAINTED_EVENING` - the shipped range, 12 to 3.
- `isPaintedEvening(range)` - whether both are sun heights (-90 to 90) and
  `highDeg` is the higher.
- `paintedWeightAt(elevationDeg, range?)` - the painted light's share in
  [0, 1]. `RangeError` for a height that is not finite.
- `parsePaintedEvening(value, warn?)` - reads `?paintevening=high,low`;
  anything else gives undefined and one warning.

## Invariants & assumptions

- 1 from `highDeg` up, 0 from `lowDeg` down, linear between, so the light
  only falls as the sun sinks.
- A range of its own, not the day look's (9 to 6 degrees): that one only
  swaps city colours, this one also moves the exposure by about two stops.
- A pinned `?lookWeights=` replaces the range (`selectPaintedWeight`).

## Why 12 to 3

Measured as the mean CIE L* of the canvas rows from 55 to 95 % down, at every
degree from 18 to -3, over open hills with a village, and at a town and a
valley around the range. The aim: no step above 5 L* per degree, and still a
day at 9 degrees.

- The largest step inside the range, and L* at 9 degrees (hills):
  - 9 to 6: 12.1 per degree, 45.8.
  - 10 to 4: 6.4 per degree (7.2 in the valley), 39.4.
  - **12 to 3: 4.2 per degree (4.6 in the valley), 33.8.** The valley reads
    43.8 at 9 degrees, the town 30.0.
  - 15 to 3: 3.2 per degree, 28.7.
  - 10 to 2: 4.9 per degree, but 5.9 in the valley, 40.9.
- The whole hand-over is worth about 32 L* over the hills and 37 in the
  valley, so a range narrower than about 8 degrees breaks the limit
  somewhere, whatever its ends.
- From 2 degrees down all these ranges draw the same: the rest is the sunset
  itself, up to 4.8 per degree in the valley.
- What would change the choice: allowing 6 L* per degree makes 10 to 2 the
  better one, 4 to 9 L* brighter between 9 and 4 degrees. That matters in
  winter: at 59 degrees north the December sun stays below 8 degrees, where
  12 to 3 draws at most a little over half of the painted light. At 51 degrees north
  its noon is at 15 to 16 degrees, above the range.

## Examples

```ts
paintedWeightAt(7.5); // 0.5
parsePaintedEvening("10,2"); // { highDeg: 10, lowDeg: 2 }
```

## Tests

`painted-evening.test.ts`: both ends exact, the default's width and its share
at 9 degrees, the link's two numbers and its refusals.

`painted-evening.property.test.ts` (fixed seed): the weight in [0, 1] and
never rising for any range, and every valid range read from a link as written
and refused when swapped.
