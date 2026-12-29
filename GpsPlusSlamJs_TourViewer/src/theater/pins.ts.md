# pins.ts

## Purpose

Puts a take right where its creator pinned the figure to a place. The recorded movement stays whole: walks, nods and hops are played on top of the way that the pins say, and from one pin to the next that way is even, as between any two keyframes.

## Public API

- `correctTake(recorded, { takeId, pins, base, start?, fromS?, origin? }) -> Corrected | null` - `recorded(t)` is the figure `t` seconds into the take, also before and after it. `null` when nothing is pinned: the take plays as it was recorded.
  - `Corrected(t, otherAt, isStill?) -> PlacedFigure` - `otherAt(actorId, agoS)` is where another actor stood `agoS` seconds before that moment (below 0: will stand) and since when it had been there, or `null`.
  - `isStill` - nothing plays: at the very moment of a pin its look is shown finished.
  - `Corrected.standAt(t, otherAt) -> Standing` - `{ around, pin, turn }`: where the figure was recorded, the pin that would leave it as it is, and how far that turns it with its look.
  - `Corrected.heldAt(t) -> Held` - what a take that goes on from this one at `t` begins with, to be given as its `start`.
  - `start` - of a take that goes on from another: the `Held` of that one, `null` when nothing is pinned there.
  - `fromS` - the second with which the take begins, 0 unless given.
  - `origin(t)` - the figure as it was recorded, where `recorded` is how it is seen and another one (in a long rest, or before the take begins). A pin is a difference to that.
- `unpinned(figure) -> Standing` - the same of a figure that nothing corrects.
- `ownPins(takeId, pins, base)` - all pins of a take in order, with the base when it was set in that take.
- `isActedAtBase(base, feet) -> boolean` - whether a figure that began there was acted nearer to where the base has put it than to where it was first recorded, in space.
- `distance(a, b)` - between two places, metres.
- None throws. The values of a pin have been through `parseTheaterScene` or `pinSet` (`theater-document.ts`).

## Invariants & assumptions

- **At a pin's moment the figure is exactly where it was put.** Before the first and after the last pin the nearest one holds.
- A pin is found again although its moment is counted in the scene and in the take: within a millionth of a second it is the same.
- **Which pins count:** a take with pins follows its own, one without follows the base of its actor. In the take in which the base was set it is one of the pins.
- **A take that goes on from another** has what that one ended with from its start (`fromS`) on, as if a pin stood there: the pin that held, or what was reached of the way to the next one. From there it goes over to its own first pin. The base of the actor reaches it only through that one, or when it was set in this take. A pin of its own at its start or before takes it off the other one.
- A pin is a difference to the recording. Its turn turns the recorded way about the figure's place at that moment, so a turned figure still walks forward. The size does not stretch the way.
- The surface below a led figure goes where the pin puts the figure, and its squash stays.
- **Between two pins** everything changes evenly with the time: place, height, turn (the short way round), size (in its logarithm, so that twice as large and half as large are equally far), nod and roll. Whom it looks at holds until the next pin.
  - **The two pins are mixed, and not the two places where they put the figure.** Halfway between two pins that are turned against each other the mean of the places would leave nothing of the steps: the figure would walk on the spot. So a step is as long as it was acted, whatever is pinned before and after it.
  - What a pin turns, it turns about the place where the figure was recorded at its moment. This place is mixed too.
  - A figure that was acted standing slides from pin to pin. That is meant: how it gets there is up to whoever sets the pins, who can add one where it should wait.
- Looking at somebody begins at the pin that says so, or when that one comes on, and ends at the next pin, each over 0.5 s. A look that is cut short by the next pin goes on from where it had come to. It keeps the way round that was the shorter one as it began, also when somebody comes on during it and both turns together are more than half a circle. So that the side stays known, each turn says how far it was led since it began, and a look counts until one has ended before the next began: in a row of pins less than 0.5 s apart all of them count. The figure turns there; turns quicker than 1.5 s are the actor's own and stay. The pin's own turn then counts for the way only. In a take that only follows the base it holds all the time.
- **A pin may put the figure at any height**, also in the air or below the floor of the stage. What the phone takes for the floor or for a sofa can be off, and the person sees where the figure belongs.
- It depends on `t` alone, and what takes long is worked out once. While a look is eased in, the moment it began is worked out again, so that costs about twice as much. In a row of looks less than 0.5 s apart this is so for each of them: the recording is asked for once a moment, and what is left grows with the square of the row, a few sums for each pair.
- Within 5 cm of whom it looks at a figure turns back to its own direction at once: there is no direction to that one.

## Example

```ts
const corrected = correctTake(recorded, { takeId, pins, base });
const figure = corrected?.(1.5, otherAt) ?? recorded(1.5);
```

## Tests

- `pins.test.ts` - each rule above with a figure that stands, walks or halts, one that is raised, and a take that goes on from another at a pin and between two.
- `pins.property.test.ts` - any way with any pins: exactly at each pin, its turn, nod and tilt too; between two pins equal times change equal parts, and every step is as long as it was acted.
