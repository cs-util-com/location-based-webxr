# `measuring/aim.ts`

## Purpose

Tells how far around the spot the person has come and whether a shot from here helps: the ring, the arrow and "good place".

## Public API

- `readAim(open, here, wasGoodPlace?): Aim`. `open` is the point being aimed at (or null), `here` the ray through the crosshair (null while the view is lost). Never throws.
  - `locked`, `live`: the parts of the ring, 0 to 1, from the shots alone and with one from here. 1 only for a good point.
  - `side`: where to walk, away from the shots so far. `both` right after the first shot and while the spot is unknown; null before it.
  - `isOnSpot`: the crosshair is within 4 degrees of the spot.
  - `isGoodPlace`: a shot from here helps.
- `NEARLY_FULL`: the ring's most without a good point.

## Invariants and assumptions

- **Turning on the spot does not count.** Angles are taken at the spot, between the places of the phone.
- After one shot the spot is where the view now meets that shot. A mark below the crosshair is therefore only known once the person has moved a little.
- **Good place:** at least 20 degrees around the spot from the first shot, 14 from every later one, or a quarter closer when the spot is too far away. The answer stays yes down to 80 % of the angle, so it does not flicker. The angles are a judgement: together they lead to three shots over about 45 degrees, which is good at 2 and at 5 m for an aiming error of 0.3 degrees. With 0.6 degrees or more they lead to a fourth or fifth shot.
- Rays and spot are in one frame with y up.

## Example

```ts
const aim = readAim(view.open, currentRay, aim?.isGoodPlace);
```

## Tests

`aim.test.ts`: turning against walking, the ring, the arrow, good places and their hysteresis.
