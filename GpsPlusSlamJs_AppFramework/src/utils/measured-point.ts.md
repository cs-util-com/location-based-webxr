# measured-point.ts

## Purpose

A point measured with rays: a person aims at one spot from several places, and the point is where the rays meet. Tells how far it can be trusted and leaves out one ray that clearly missed.

## Public API

- `measurePoint(rays, limits?): PointQuality`. A ray is `{ origin, direction }`; the direction may have any length but zero. Never throws.
  - `state` and `reason`:
    - `none`: there is no `point`. `no-rays`, `one-ray`, `same-view` (under 10 degrees between the rays), `behind-camera`, `too-far`, `degenerate` (also for rays that are not finite).
    - `weak`: `few-rays` (two), `small-angle` (a step to the side helps most), `large-error` (go closer or add a ray).
    - `good`: `ok`.
    - `conflict`: `views-disagree`. There is a `point`, but do not use it.
  - `errorM`: the expected error the worst way, which is along the view; about 95 % of points are closer, as long as the hand is as steady as assumed.
  - `placesErrorM`: the same for rays of the assumed hand from these places, however far these rays really miss. `good` and `weak` are judged by it.
  - `covariance`: the variance of the point (`Symmetric3`, square metres), in the frame of the rays.
  - `angleDeg` (largest between two rays), `distanceM` (mean), `residualDeg` (the worst used ray), `used`.
  - `badRay`: the index of the one ray that is left out, or null.
- `errorAlongM(point, direction): number`: the expected error in one direction, given in the frame of the rays with any length; `errorM` for a direction of length zero. Never throws.
- `MEASURED_POINT_LIMITS`: the default limits.

## Invariants & assumptions

- **Three signals together,** because each alone is fooled: rays from nearly one spot always agree and still miss in depth, and a small expected error says nothing about a ray aimed at something else.
- **One bad ray is named from four rays on.** Any two of three can meet well enough to blame the third. It is named only when all others agree without it and the next suspect fits at least four times worse.
- **The error has a direction.** Rays over few degrees are sharp across the view and blunt along it: three rays over 12 degrees at 2 m give 2 cm to the side and about 20 cm along. `errorAlongM` is never larger than `errorM`. To know the error of a length, read both ends along the line between them. In simulated tries (5 cm to 1.87 m long, 1 to 5 m away, over 12 to 60 degrees) that held for 95 % of the lengths or more, also for short ones: where an error in depth tilts the measured line, the error along it grows with it.
- **The rays may raise the error, never lower it.** When three or more rays miss the point by more than the assumed errors explain, `errorM` grows by that factor (the root of the summed squares over the free values, two per ray less three) and `covariance` by its square. Rays that agree better than assumed change nothing, because a few rays agree by chance. It needs no knowledge of the person.
  - Simulated with a hand of 0.6 degrees, twice the assumed one: the stated error holds for 86 % of the points instead of 73 %. With the assumed hand it is 96 % instead of 95 %.
  - **`state` does not follow it:** good or weak is judged by `placesErrorM`, the error the assumed hand has from these places. What asks how far to walk for a good point reads that one too. Otherwise the assumed hand itself would scatter one in five points out of good (three rays over 60 degrees at 5 m) and cost a further shot. So a good point may state an error above its limit.
  - It does not find a ray aimed at a wrong spot when all other rays come from one other place.
- **Rays are weighted by distance:** the error across a ray grows with it, on top of the error of the phone's own position. Five rounds settle the weights.
- The limit of `residualDeg` is 1 degree, and more from closer than about 2 m, where 1 cm of position error alone is a large angle.
- **All limits are provisional.** They rest on made-up rays with 0.3 degrees of aiming error and 1 cm of position error per axis; how steadily a hand aims a phone has not been measured.
  - Expected error with three rays over 30 / 60 / 90 degrees: at 2 m 7.9 / 4.1 / 2.9 cm (limit 5), at 5 m 15.3 / 7.9 / 5.6 cm (limit 10). So 60 degrees is good and 30 is weak.
  - With 0.1 degrees of aiming error 30 degrees would already be good at 5 m; with 1.0 even 90 degrees would be weak.
- Rays must share one tracking frame. That is the caller's to know.

## Example

```ts
const quality = measurePoint(rays);
if (quality.state === 'good') place(quality.point, quality.errorM);
```

## Tests

- `measured-point.test.ts`: exact rays, each state and reason, one missed ray, broken rays, the real error against the expected one, also by direction, a hand less steady than assumed, and how often the right ray is blamed.
- `measured-point.property.test.ts`: any mark and places, a shifted frame, and the error by direction.
- Made-up rays: `test-utils/aim-rays.ts`.
