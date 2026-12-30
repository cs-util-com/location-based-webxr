# `measuring/aim.ts`

## Purpose

Tells how far around the spot the person has come and whether a shot from here helps: the ring, the arrow and "good place".

## Public API

- `readAim(open, here, wasGoodPlace?): Aim`. `open` is the point being aimed at (or null), `here` the ray through the crosshair (null while the view is lost). Never throws.
  - `locked`, `live`: the parts of the ring, 0 to 1, from the shots alone and with one from here. 1 only for a good point.
  - `side`: where to walk, away from the shots so far. `both` right after the first shot and while the spot is unknown; null before it.
  - `isOnSpot`: the crosshair is within 4 degrees of the spot.
  - `isGoodPlace`: a shot from here helps.
- `NEARLY_FULL`: the ring's most without a good point. A ring is this full exactly from the needed angle on, and with two shots it then needs a third view, not more walking.

## Invariants and assumptions

- **Turning on the spot does not count.** Angles are taken at the spot, between the places of the phone.
- After one shot the spot is where the view now meets that shot. A mark below the crosshair is therefore only known once the person has moved a little.
- **Good place:** at least 25 degrees around the spot from each shot so far, for the second and the third shot, and for the third the three together have to reach 55 degrees. From the fourth on 14 degrees are enough. Or a quarter closer when the spot is too far away. The answer stays yes down to 80 % of the angle, so it does not flicker.
  - Why 55: with made-up rays and an aiming error of 0.3 degrees, three shots over 54 degrees end a point in 54 % of the tries at 2 m, 70 % at 3 m and 79 % at 5 m. Over 50 degrees they never do at 3 m, over 45 degrees neither at 2 nor at 5 m. The rest needs a fourth shot, a less steady hand more often.
  - A place between two shots far apart is good as well. The place of an earlier shot never is: a second shot from there repeats the mistake of the first, and nothing would disagree. A place close to it nearly does the same: two nearly equal shots outvote a first one that is right or wrong alike.
- Rays and spot are in one frame with y up.

## Example

```ts
const aim = readAim(view.open, currentRay, aim?.isGoodPlace);
```

## Tests

`aim.test.ts`: turning against walking, the ring, the arrow, good places and their hysteresis.
