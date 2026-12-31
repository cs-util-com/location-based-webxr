# figure-acting.ts

## Purpose

How a recorded head moves a figure with a skeleton: what the figure bears of it, standing and walking, which of its drawings is seen, and all of it at one moment.

## Public API

- `measureActing(skin, limbs, limits, step?)`: bit by bit, as `measureLimits` of `figure-player.ts`, whose `limits` have to know the walk. Gives `ActingLimits`. `step`: from `measureStep`.
- `sideSeen(was, turn, isStep, gap?) -> "front" | "step" | "back"`: which drawing shows a body turned by `turn`, after `was` (`null` at first).
- `hasStep(limits, steps)`: whether legs that walk so much can be shown by the drawing of a step.
- `actedMoment(limits, head, steps, side) -> { moment, isStep, isMirrored }`: what `bendFigure` takes. `isStep`: the mesh of the step is bent, `isMirrored`: and is seen the other way round.
- `ActedHead`: radians and parts of the height; `turn` and `neck` go to the picture's right.
- Nothing throws.

## Invariants & assumptions

- A head is held softly within its corners: 26 degrees of nod, 14 of tilt, 30 between head and body. Up to 0.6 of the way it goes free. The body has a third of nod and tilt.
- The figure is measured in all corners at once. The nod is measured last, on top of all else, and gets smaller alone: a head that sits on its shoulders bears little of it, and must still tilt and turn. What is not borne of the rest makes all of that smaller.
- Wider corners show less of a usual head. While it walks, seen from the front, the king bears 0.8 of the nod with these, 0.41 with 48 degrees between head and body, and none with 36, 20 and 60; the jester 0.51, none and 0.33. A tilt of 20 in place of 14 costs little. With 48 a glance over the shoulder goes further.
- A lean of the body presses the legs of a walk, so it is measured apart from the head. Half of what is borne is taken, since between the moments that are looked at a lean presses more.
- Where the legs alone are near the limit all corners are looked at.
- The body, not the head, decides which side is seen, and one angle is for picture and mirroring. The back is seen from 110 degrees on and until 95. Without a gap a figure that turned to walk flickered through the drawing of a step, with 30 degrees one walked on for two seconds showing its back.
- Both drawings make the same step, the shorter of the two, so that no foot slides when one takes over.
- Below a share of 0.2 the first drawing takes over again: with its legs apart the drawing of a step does not stand.

## Tests

`figure-acting.property.test.ts`: heads as a phone records them and a wilder one, on nine figures.
