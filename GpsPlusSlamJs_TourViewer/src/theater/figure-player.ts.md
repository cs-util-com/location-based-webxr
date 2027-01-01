# figure-player.ts

## Purpose

How far each joint of a figure can go before its picture looks broken, and where all of it is at a moment of a movement.

## Public API

- `limitsOf(skin, limbs, strength, walk?) -> FigureLimits`, and `measureLimits(..., poses?)`, the same bit by bit for a page that must not stand still: it rests after at most about 20 looks at the mesh. With `poses` only those movements are measured and can be played.
- `OwnWalk`: what the walk of one figure has of its own: its `seed`, and the arms that only the guess holds still (`unsure`). Part of the limits.
- `measureStep(skin, feet, limbs, strength, limits) -> StepLimits`, bit by bit: how much of the walk the drawing of a step bears.
- `createFigurePlayer(skin, limbs, { strength, limits, hasMouths, step? }) -> FigurePlayer`: `(id, second, heading) -> { moment, loud, isOwn, isMirrored }`; `isOwn`: the movement's own drawing is seen now, `isMirrored`: the other way round. Takes no time, also with the limits of a moment ago.
- `measureOwn(skin, strength, limits, id)`: the same limits, with the movement `id` followed no more than the mesh `skin` of another drawing bears, too.
- `movesUnasked(limits, limb)`: whether an arm swings a little although it counts as held still, as long as no person said that it is.
- `isMovable(limits, limb)`, `limits.overlaps[limb]`: whether a setting of the limb can change anything.
- `BEARABLE`, `STRENGTH`: the limits and the range of the one number for all movements. `HIDDEN`: how much may fold where a limb lies over it. Nothing throws.
- For `figure-acting.ts`, which measures a recorded head by the same rules: `mostOf`, `isBorne`, `followAt`, `besides`, `sidesOf`, `swingsOf`, `STEP_SEEN`, `STEP_ASIDE`.

## Invariants & assumptions

- First each joint alone is turned both ways until a triangle is stretched 2.8 times, pressed to 0.22, or folds. A movement that wants more shrinks as a whole: one that stopped at its limit would stand still in its middle.
- Then each movement is looked at from eight sides, and between the front and the first side also each 15 degrees, at 10 to 16 moments and at each of its keys (a nod is at its deepest there, between two of the others), and is followed less (first the head, then the rest) until nothing is stretched more than 3.4 times or pressed under 0.13. Between two of those steps it is followed no more than both bear: an arm that points can be fine at 22 and at 45 degrees and fold at 37. Between those moments it stays within `never` (3.8 and 0.05), and nothing folds: that is what the test holds.
- Around a held thing more is borne (4 and 0.12 for a joint, 4.5 and 0.1 for a movement): what is pressed there looks covered by the thing. An arm goes about a fifth further by it. A fold is the harder limit, so an arm with something over the body still moves far less than a free one: 12 degrees with a spear, 4 to 8 with an axe over a leg.
- With something in a hand it is looked at from nine sides, two of them right after it has turned its back: some folded there alone. In a few hundred figures with things put at random none folded.
- A body that turns gets narrower, and two stiff things beside each other would be pushed together. `narrow` is the most of 1, 0.75, 0.5, 0.35, 0.2 and 0.1 at which the turn alone presses nothing under 0.3, or under 0.2 with nothing in the hands. A shield, large ears or horns beside a head are pressed against it in the same way. As long as nothing was done about that, a turn that was not borne left no room at all, and the figure stood still in every movement. From 0.14 to 0.3 instead of 0.2 were tried on eleven figures, six of them painted: all gave the same.
- When a drawing takes over in the middle of a movement, both follow the lesser of the two: neither folds, and nothing jumps. The ranges of the joints stay those of the first drawing.
- A strike is made by the arm with something in its hand, or else by the only one that is held still in a walk, or else by the one with much more of the picture beyond its hand (at least 0.22 of the height and 1.4 times the other: painted blades gave 0.30 and 0.32, open hands up to 0.16, so 0.17 to 0.29 choose the same), or else by the free one. A blade is too wide for `held-guess.ts`, and without this the empty hand struck.
- The arms are chosen once, from the mesh of the first drawing, and are part of the limits (`arms`). When each mesh chose for itself, a second drawing with more at its other hand was measured with that arm and then torn by the first one.
- `strength` makes swings larger. An arm that points somewhere is there from 1 on; below it goes part of the way.
- Limits of a joint were tried from 1.6 and 0.5 to 6 and 0.04. At the tight end an arm stops at 45 degrees and a robe hardly moves. At the loose end the king's sleeve, which lies on his body, folds up beside him like a wing.
- A walk has no keys: `figure-walk.ts` makes it, and here it is only measured, at 24 moments of 11.3 strides from each side. What is followed of it is looked for in the steps of the slider (`STRENGTH.step`, 0.05), so a wilder walk never steps shorter than a calmer one. With steps of 0.1 a figure that bears 0.65 and not 0.7 fell back to 0.6 there. Body and legs are tried together first, then the legs alone, then the body with them.
- The drawing of a step is seen from 34 to 100 degrees to either side, to the left the other way round. It is painted half from the side, so its steps never come nearer to the viewer than from 45 degrees. All else of a walk shows the first drawing, and so does all of it when that one bears no step at all.
- An arm with something in its hand swings 0.4 of the way in a walk. So does one that only the guess holds still, seen from the front; in the drawing of a step it swings all of it. A limb that a person holds still (`isHeldStill`) does not move at all, in both drawings, whatever is in its hand. A leg is only ever held still by a person.
- In the drawing of a step the held thing can be in the other hand than in the first one; then the arms change places.
- Between the legs of that drawing up to 1 % of the figure may be folded, and a length there may get 6 times longer: a leg lies over it. Nothing else folds.
- Strengths 0.2 to 1.8: at 0.2 a walk is a shuffle, 1 reads at a glance, 1.8 is hardly longer in its step than 1.5: more would spread the legs.
- All values were chosen on seven figures: king, jester, squirrel, a robot, arms far from the body, a spear across it, a robe. About twenty painted figures were looked at with them later, orcs, knights, robes, archers: none tore. What touches an arm is still pulled along with it.

## Example

```ts
const limits = limitsOf(skin, skeleton.limbs, 1);
const play = createFigurePlayer(skin, skeleton.limbs, {
  strength: 1,
  limits,
  hasMouths: false,
});
bendFigure(skin, play("walking", 0.4, 0).moment, out);
```

## Tests

`figure-player.property.test.ts`: eight figures, two strengths, every movement, one of them with a spear and with two things in its hands, points put elsewhere at random, a deep nod with the neck point near the chin, a walk with a shield beside the head, a blade that nobody marked as held in either hand, and a second drawing that takes over in strike, cast and guard: one with lines at the hand, and one that shows more at the other hand than the first. The feet of a walk, the drawing of a step, the arms and what is held still: `figure-walk.property.test.ts`. That it rests often enough and knows what the figure holds: `figure-measuring.test.ts`.
