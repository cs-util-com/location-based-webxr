# two-finger-lock.ts

## Purpose

What two fingers mean: a pinch, a twist or a common shift, and how far the item turns for a twist.

## Public API

- `meaningOf(start, now, thresholds)`: the change of the distance, the twist and the way of the middle, each as a share of its own threshold; the first to reach it, the largest when several do at once, null before.
- `movedPair(pair, a, b)`: the pair after a step. The twist is summed from step to step, so it goes on past half a circle.
- `gearedTurnDeg(twistDeg, gear)`: `half`, `full`, or `soft` (a quarter of the fingers' speed at the lock, rising to their full speed at 45 degrees).
- `spanPx`, `middleOf`: fingers closer than 20 px count as 20 px apart.

## Invariants and assumptions

- A closing pinch counts as much as an opening one: the share is of the larger over the smaller distance.
- `soft` is the integral of a smoothstep: neither the turn nor its speed jumps, and it never runs backwards.

## The defaults: 8 %, 10 degrees, 24 px

They come from simulated fingers, not from a phone (`ar-gesture.sweep.test.ts` says how they move; 2 px of tremor, 9000 gestures per value). How often the wrong meaning won, one threshold changed at a time:

- pinch: 13.1 % at 4 %, 5.2 % at 6 %, **2.5 % at 8 %**, 1.7 % at 10 %, 1.5 % at 12 and 15 %.
- twist: 1.8 % at 5 degrees, 1.3 % at 7, **2.5 % at 10**, 6.2 % at 12, 10.6 % at 15, 15.3 % at 20.
- shift: 19.5 % at 10 px, 9.9 % at 16, 6.1 % at 20, **2.5 % at 24**, 1.7 % at 30, 2.4 % at 40.

What that says:

- The errors behind a shift of less than 24 px or a twist of more than 10 degrees are twists read as shifts: with the thumb at rest the middle of a wide grip travels 24 px before the fingers have turned by 11 degrees. The two thresholds belong together; raising the twist needs a longer shift.
- 7 degrees, 10 % or 30 px would each be a little better here. The gain (about one gesture in a hundred) is smaller than what the simulation can be trusted with, and each costs more of the way or more accidental turns when only the shift is meant.
- What would change the defaults: hands that tremble more (at 3 px the pinch at 8 % is wrong in 4.6 %, at 10 % in 2.8 %), or people who twist with a resting thumb and a grip wider than 280 px (then 30 px).
- About a third of the way of a gesture is over before its meaning is settled, at every value.

Grace (how soon the second finger must follow so that a move is taken back; one gesture in ten was made to land 120-350 ms late): a stray move was written in 5.0 % at 100 ms, 4.0 % at 150, **3.4 % at 200**, 2.4 % at 250, 1.4 % at 300, 0.3 % at 350. These follow from the assumed landing times alone; a longer grace only costs a short move that is taken back when a second finger follows it on purpose.

To measure again: `AR_GESTURE_SWEEP_OUT=<file> pnpm run test:unit src/ar-edit/ar-gesture.sweep.test.ts` (about two minutes).

## Tests

`two-finger-lock.test.ts`: each meaning, the larger share, touching fingers, a turn past a full circle, the gears.
