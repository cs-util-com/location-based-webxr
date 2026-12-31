# step-guess.ts

## Purpose

A skeleton for the drawing of a step, which is seen from the side. Nobody corrects it, so what cannot be read makes the drawing unused.

## Public API

- `seenStep(pixels) -> SeenStep | null`: what the drawing shows. `null` when no walk can be made of it: there is no head, the legs are not seen apart for 0.12 of the height (rows near the ground where the feet are one again do not count), the feet are less than 0.1 apart, or it goes to the left.
- `stepSkeleton(seen, front, place) -> { skeleton, feet }`: the skeleton for the figure whose own one is `front`, and how its feet are painted. Nothing throws.

## Invariants & assumptions

- The legs are followed up from the ground until they meet, or until one gets 1.9 times as wide.
- The feet of a step are not level. The ankle is where the leg is thinnest between 0.05 and 0.11 above the lowest point of its own foot, and the tilt is the slope of the edge that stands, without the outer 15 % at toe and heel. No tilt is more than 0.6 radians.
- The hip joints are at the height that the figure's own skeleton has for its hips. Where clothes hang lower, they are 0.08 above the edge where the legs come out, but at least 0.16 above the higher ankle: what hangs before them hardly moves then. The hips themselves are half as much lower.
- Sideways the hips are 0.6 of the way from the middle between the ankles to the neck, for the body leans. The joints are as far apart as in the figure's own skeleton, times 0.8.
- The head, the hands, the elbows and what the hands hold come from the guess of `skeleton-guess.ts` on this drawing.
- To the right walks who has the own right side at the viewer, so the right leg is before the left one.

## Tests

`step-guess.test.ts`: feet that are flat, on their toes and on their heel, a skirt, a staff in the hand, and what is no step.
