# `measuring/aim.ts`

## Purpose

Tells how far around the spot the person has come and which way helps most: the ring and the arrow. Both are a hint; a shot counts from anywhere.

## Public API

- `readAim(open, here): Aim`. `open` is the point being aimed at (or null), `here` the ray through the crosshair (null while the view is lost). Never throws.
  - `locked`, `live`: the parts of the ring, 0 to 1, from the shots alone and with one from here. 1 only for a good point.
  - `side`: where to walk, away from the shots so far. `both` right after the first shot and while the spot is unknown; null before it.
  - `isOnSpot`: the crosshair is within 4 degrees of the spot.
- `NEARLY_FULL`: the ring's most without a good point. A ring is this full exactly from the needed angle on, and with two shots it then needs a third view, not more walking.

## Invariants and assumptions

- **Turning on the spot does not count.** Angles are taken at the spot, between the places of the phone.
- After one shot the spot is where the view now meets that shot. A mark below the crosshair is therefore only known once the person has moved a little.
- **The needed angle is 55 degrees** until three shots tell more: with made-up rays and an aiming error of 0.3 degrees, three shots over 54 degrees end a point in 54 % of the tries at 2 m, 70 % at 3 m and 79 % at 5 m. Over 50 degrees they never do at 3 m, over 45 degrees neither at 2 nor at 5 m. With three shots or more it is solved from the error of their places (`placesErrorM`), so shots that scatter never empty the ring.
- Rays and spot are in one frame with y up.

## Example

```ts
const aim = readAim(view.open, currentRay);
```

## Tests

`aim.test.ts`: turning against walking, the ring, the arrow, a crosshair that left the spot.
