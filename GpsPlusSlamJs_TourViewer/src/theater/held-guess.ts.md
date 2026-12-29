# held-guess.ts

## Purpose

What the hands of a figure hold, where its outline gives that away.

## Public API

- `guessHeld(ground, skeleton) -> Holding`: for each hand a stick or nothing. Rests on where the skeleton has its hands and arms.
- `withGuessedHeld(ground, skeleton) -> Skeleton`: adds that to a skeleton from before anything could be held. One that says what is held, also nothing, comes back as it is. Nothing throws.

## Invariants & assumptions

- A thing is a part of the outline that is thinner than an arm (half of it under 0.018 of the height), long, on a line through the hand, and goes at least 0.09 beyond it. Two parts on one line are one thing that lies over the hand or the body. A part along the arm is the arm.
- Where that is not certain there is nothing: a robe that has gone stiff is worse than a staff that a person has to set.
- It finds a staff beside a robe. It does not find a spear of which only two short ends are seen, an axe or a knife over the legs, nor any blade: only the outline is looked at. How far a hand may be from the line was tried from 0.04 to 0.12: that found no more and nothing wrong on nine figures.

## Example

```ts
const skeleton = withGuessedHeld(groundOf(pixels), kept);
```

## Tests

`held-guess.test.ts`.
