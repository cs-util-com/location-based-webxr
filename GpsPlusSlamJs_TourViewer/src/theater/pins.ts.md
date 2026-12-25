# pins.ts

## Purpose

Puts a take right where its creator pinned the figure to a place. The recorded movement stays: nods, steps and hops are played on top of the way that the pins say.

## Public API

- `correctTake(recorded, { takeId, pins, base, start? }, rules?) -> Corrected | null` - `recorded(t)` is the figure `t` seconds into the take, also before and after it. `null` when nothing is pinned: the take plays as it was recorded.
  - `Corrected(t, otherAt, isStill?) -> PlacedFigure` - `otherAt(actorId, agoS)` is where another actor stood `agoS` seconds before that moment (below 0: will stand) and since when it had been there, or `null`.
  - `isStill` - nothing plays: at the very moment of a pin its look is shown finished.
  - `Corrected.standAt(t, otherAt) -> Standing` - `{ around, pin, turn }`: where the figure was recorded, the pin that would leave it as it is, and how far that turns it with its look. In a jump it is the one that is jumped to.
  - `Corrected.heldAt(t) -> Held` - what a take that goes on from this one at `t` begins with, to be given as its `start`.
  - `start` - of a take that goes on from another: the `Held` of that one, `null` when nothing is pinned there.
- `unpinned(figure) -> Standing` - the same of a figure that nothing corrects.
- `ownPins(takeId, pins, base)` - all pins of a take in order, with the base when it was set in that take.
- `isActedAtBase(base, feet) -> boolean` - whether a figure that began there was acted nearer to where the base has put it than to where it was first recorded, in space.
- `goingOver(farM, isOnThing, jumpS?) -> { leavesS, at }` - how a figure gets from one place to another without walking: a jump, or straight where they are next to each other. `farM` is the most they are apart while it goes. `at(a, b, k)` is the place with `k` of the time gone.
- `distance(a, b)` - between two places, metres.
- `heldNear([x, z], radiusM)` - a way held softly near its middle.
- `HEIGHT_M`, `RADIUS_M`, `WALK_K`, `JUMP_S` - the thresholds below.
- None throws. The values of a pin have been through `parseTheaterScene` or `pinSet` (`theater-document.ts`).

## Invariants & assumptions

- **At a pin's moment the figure is exactly where it was put.** Before the first and after the last pin the nearest one holds.
- A pin is found again although its moment is counted in the scene and in the take: within a millionth of a second it is the same.
- **Which pins count:** a take with pins follows its own, one without follows the base of its actor. In the take in which the base was set it is one of the pins.
- **A take that goes on from another** has what that one ended with from its second 0 on, as if a pin stood there: the pin that held, the one a jump under way leads to, or on a walked way what was reached of it. From there it goes over to its own first pin. The base of the actor reaches it only through that one, or when it was set in this take. A pin of its own at second 0 or before takes it off the other one.
- A pin is a difference to the recording. Its turn turns the recorded way about the figure's place at that moment, so a turned figure still walks forward. The size does not stretch the way.
- **Between two pins** both corrected places are worked out and the figure goes from the first to the second:
  - Along with its steps, when neither pin raises or lowers it by more than `HEIGHT_M` and it walks at least `WALK_K` times as far as the change. How far it is follows the way walked: where it halts nothing moves. Sway within 0.15 m is no way.
  - Otherwise in one jump of `JUMP_S` that lands at the second pin's moment, or in the time there is between them. Its arc rises up to 0.1 m above the higher end. So also from a sofa to a chair of the same height.
  - Straight and without a jump where the two are less than 0.1 m apart on furniture, or less than 1 cm on the ground.
  - The two corrections are compared, not the two places: a jump that was acted needs no second one. The most they are apart counts, over the whole way for the walk and over its own time for the jump: a pin that only turns the figure changes nothing at its own moment, and just before it the turned way of a walking figure is a metre beside the other.
  - Turn, size (in its logarithm), nod and roll go over in the same time.
- **On furniture:** a pin that raises the figure by more than `HEIGHT_M` holds its steps within `RADIUS_M` of the pin. Near it they are as they were acted, further out ever shorter, and none is longer than it was. A way that was acted up there is not held.
- Looking at somebody begins at the pin that says so, or when that one comes on, and ends at the next pin, each over 0.5 s. A look that is cut short by the next pin goes on from where it had come to. It keeps the way round that was the shorter one as it began. The figure turns there; turns quicker than 1.5 s are the actor's own and stay. The pin's own turn then counts for the way only. In a take that only follows the base it holds all the time.
- Nothing is put below the floor, or below where it was recorded if that is lower.
- It depends on `t` alone, and what takes long is worked out once. While a look is eased in, the moment it began is worked out again, so that costs about twice as much.
- Within 5 cm of whom it looks at a figure turns back to its own direction at once: there is no direction to that one.

### What the thresholds were tried on

The five motions of `synthetic-head-motion.ts` and a person who sways 2, 4 and 8 cm to each side. Only one value is changed at a time.

- `WALK_K` (2), 1 to 4, for changes of 0.1 to 2 m within 4 and 8 s:
  - Walking at 1.2 m/s takes in 1 m at every value; 2 m within 4 s jumps from 3 on, and at 2 makes it at most 0.15 m/s faster.
  - A small character that is hopped along (2.6 m in 8 s) takes in 1 m up to 2, 0.6 m up to 3 and 0.3 m at 4. At 1 it takes in 2 m and slides by 0.23 m/s.
  - At 1 the strongest sway carries it over 0.1 m; from 1.5 on nothing does. So 1.5 to 3 are all fit.
- Sway that is no way (0.15 m), 0.03 to 0.2: at 0.03 and 0.05 leaning and sway carry the figure over changes up to 0.1 m, at 0.1 the strongest sway over 0.05 m, from 0.15 on none. Walking and hopping are the same at each.
- `JUMP_S` (0.6), 0.3 to 1: up to a table of 0.7 m it falls with 3.3, 1.9, 1.2, 0.8, 0.5 and 0.3 times the earth's pull at 0.3, 0.4, 0.5, 0.6, 0.8 and 1 s. Below 0.5 s that is a shot, above 0.8 s it floats. On the ground, where the arc is flat, it floats at 0.6 s already (0.2 times).
- `HEIGHT_M` (0.1), 0.02 to 0.3: a pin that is 3 cm off by hand makes a walking figure jump at 0.02, one that is 8 cm off at 0.05. From 0.2 on a step of 18 cm is walked up through the air.
- `RADIUS_M` (0.25), 0.15 to 0.5: of a walk of 9.6 m between 2 and 6 percent is left at any of them, and it ends at the radius. Leaning keeps 81 percent of its way at 0.15, 92 at 0.25 and 98 at 0.5; the strongest sway 74, 88 and 97. So the value is a question of how large the furniture is.

All of this is made-up movement; none of it was judged on a phone.

## Example

```ts
const corrected = correctTake(recorded, { takeId, pins, base });
const figure = corrected?.(1.5, otherAt) ?? recorded(1.5);
```

## Tests

- `pins.test.ts` - each rule above with a figure that stands, walks or halts; a take that goes on from another at a pin, on a walk and in a jump.
- `pins.property.test.ts` - any way with any pins: exactly at each pin, its turn, nod and tilt too, never below the floor; with one raising pin never out of the radius and no step longer; between two pins no step longer than a walk or a jump makes it; a figure that sways or drifts slides less than 1.1 cm on its way to a pin, also when it is only turned.
