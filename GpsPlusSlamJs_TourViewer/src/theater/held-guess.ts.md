# held-guess.ts

## Purpose

What the hands of a figure hold, where its outline gives that away.

## Public API

- `guessHeld(ground, skeleton) -> Holding`: for each hand a stick or nothing. Rests on where the skeleton has its hands and arms.
- `handOnThing(ground, shoulder, canBe) -> Spot | null`: in cells, where something long and thin (0.13 of the height and more) goes over into the figure, nearest to the shoulder of those that `canBe` a hand.
- `withGuessedHeld(ground, skeleton) -> Skeleton`: adds that to a skeleton from before anything could be held. One that says what is held, also nothing, comes back as it is. Nothing throws.

## Invariants & assumptions

- A thing is a part of the outline that is thinner than an arm (half of it under 0.018 of the height), long, on a line through the hand, and goes at least 0.09 beyond it. Two parts on one line are one thing that lies over the hand or the body, unless more than 0.25 of the height is between them: that is the hilt on the back and the blade in the hand. A part along the arm is the arm.
- Where that is not certain there is nothing: a robe that has gone stiff is worse than a staff that a person has to set.
- It finds a staff beside a robe. It does not find a spear of which only two short ends are seen, an axe or a knife over the legs, nor any blade: only the outline is looked at. How far a hand may be from the line was tried from 0.04 to 0.12: that found no more and nothing wrong on nine figures.

- One part is at least 0.06 long. With 0.045 the fringes of a robe were taken for sticks. For `handOnThing` lengths from 0.09 to 0.17 were tried: below 0.13 the head of a staff and an arrow count, above it a short staff is missed.

## Example

```ts
const skeleton = withGuessedHeld(groundOf(pixels), kept);
```

## Tests

`held-guess.test.ts`.
