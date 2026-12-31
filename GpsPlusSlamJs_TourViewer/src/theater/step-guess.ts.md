# step-guess.ts

## Purpose

A skeleton for the drawing of a step, which is seen from the side. Nobody corrects it, so what cannot be read makes the drawing unused.

## Public API

- `seenStep(pixels) -> SeenStep | null`: what the drawing shows. `null` when no walk can be made of it: there is no head, the legs are not seen apart for 0.12 of the height, the feet are less than 0.1 apart, or it goes to the left.
- `stepSkeleton(seen, front, place) -> { skeleton, feet, clothes }`: the skeleton for the figure whose own one is `front`, how its feet are painted, and what hangs over its legs. Nothing throws.
- `Clothes`: `out` is the middle of each leg where it comes out of the clothes. `between(at)` says how much nearer a place is to a tip that hangs free between the legs than to the legs, or `-Infinity` where there is none.

## Invariants & assumptions

- The legs are followed up from the ground until they meet, or until one gets 1.9 times as wide.
- The feet of a step are not level. The ankle is where the leg is thinnest between 0.05 and 0.11 above the lowest point of its own foot, and the tilt is the slope of the edge that stands, without the outer 15 % at toe and heel. No tilt is more than 0.6 radians.
- The hips, and the joints of both legs, are at the height that the figure's own skeleton has, scaled to this drawing. What it wears does not matter: joints at the edge of a skirt hardly bend it, and the thighs cut into it.
- The head, the hands and the elbows come from the guess of `skeleton-guess.ts` on this drawing.
- To the right walks who has the own right side at the viewer, so the right leg is before the left one.

## Tests

`step-guess.test.ts`: feet that are flat, on their toes and on their heel, hips under clothes of four lengths, where the legs come out of a skirt, and what is no step.
