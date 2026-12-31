# skeleton-guess.ts

## Purpose

A first skeleton from the outline and the proportions of a body, and from the colour of its face where the outline does not tell.

## Public API

- `guessSkeleton(pixels, layout, neckSeen) -> Skeleton`: `layout` and `neckSeen` as the head finder says them. Always gives all points; what it made up has a low `sure`.

## Invariants & assumptions

- The head finder names a place in the outline that can be a wrist or a waist, or none, and then the middle of the picture counts. So the head is looked for once more: the highest place over the feet that is at least 0.034 of the height deep and hangs on the body by something as thick as a neck. When the two are more than 0.06 apart, this one holds, the neck is 0.155 of the body below the crown and asks to be looked at.
- A neck that the head finder has seen stays. Without one, a place where the figure gets much wider is the chin.
- A narrow place that is over 0.66 as wide as the head is thick is no neck but a jaw, seen under large ears or under a brim. Then the neck is where the colour of the face ends in the middle, and the shoulders are 0.02 below it: no neck is seen between them. The colour of the face is the one that at least 0.4 of the head has, light and shadow not counted. When the head has no such colour, or it goes on over a bare chest (more than 0.45 of the body below the crown), the place that was seen stays: so it is with a plain outline, a helmet, and a beard under a hat.
- Hands are the far ends of what is as thick as an arm, elbows and knees are half way. A long thin thing beside the figure comes first: the hand is where that goes over into the figure, not at the end of a wide sleeve below it.
- An arm that reaches further than 0.5 of the body holds something, also when that is as broad as an arm. The hand is then the fist: the last place 1.2 times as thick as the thinnest one that follows it, where the thing begins. It is looked for in the outline alone.
- The end of an arm can be the end of the fingers. When a patch of the face's colour begins there and reaches no further than 0.15, the hand is its middle. A longer one is a bare arm or a figure of one colour.
- The hips are a little above where the legs part. The gap between two arms is not that between two legs: nothing of the body lies in it. When that place is more than 0.62 of the way from the neck to the feet, a coat hides the legs, and the hips are at 0.4 of that way. Feet that are not seen stand 0.055 to 0.12 of the body aside.
- A cloth that hangs between two legs hides where they part: clear ground is on both of its sides. The hips are over the middle of the feet then, at 0.45 of the way from the neck, and asked for.
- The numbers for jaw, fist, palm and cloth were moved one at a time on six drawings of one stocky figure with a sword, and on eleven others that must stay as they are. The points stay within 0.04 of where they were read for a jaw from 0.55 to 0.72, a neck up to 0.01 above the end of the colour, a colour within 0.03 to 0.05, a gap for a mouth from 0.08 to 0.14, a fist 1.15 to 1.25 times as thick, a palm of 0.14 to 0.17, a cloth from 0.42 to 0.46. Outside: a jaw from 0.74 is a neck again; a gap under 0.08 ends at an open mouth; a fist from 1.3 is the forearm; a palm of 0.2 is a sleeve in a colour near that of the face. The 0.45 for a cloth and the 1.2 for a fist rest on that one figure alone.
- Those numbers were moved one at a time on 21 painted figures with a skeleton set by hand: 0.026 to 0.042 deep, 0.01 to 0.025 for a neck, 0.04 to 0.09 apart, 0.13 to 0.18 for the neck, 0.36 to 0.46 for hidden hips. The mean distance to the hand-set points changes by 0.024 of the height at most (a hand, with a shorter neck), mostly by under 0.01.
- The limit of 0.62 is a choice between two things. With 0.5 to 0.58 the hips are nearer to those set by hand (off by 0.05 to 0.06 instead of 0.07), but the legs of a robot and of three painted figures swing only half as far, since their seam then lies where the legs are one piece. With 0.7 the hips are off by 0.08.
- Taking the worse of each pair of points, the head is off by 0.03 of the height on average, a foot by 0.03, a knee or hip joint by 0.07, a hand by 0.17: hands before the body stay unseen.
- An arm is held still in a walk when it lies on the body for more than 65 % of its lower half, points up, or holds something that reaches further than 9 % of the body beyond the hand. The way to what it holds has to lead through the hand: a broad hip beside it is not held.
- What the hands hold comes from `held-guess.ts`; `held` is always there, also when it is empty.
- It is wrong where neither outline nor colour tells: a hand before the body, a neck under a helmet, a shield before an arm, large horns, animals on four legs. `sure` is low there.
- It ran on the painted characters, a robot, arms far from the body, a spear across it and a robe.

## Tests

`skeleton-guess.test.ts`.
