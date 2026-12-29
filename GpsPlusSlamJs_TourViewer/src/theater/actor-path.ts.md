# actor-path.ts

## Purpose

Where one actor's figure is at any second of the scene: in its takes as it was acted, and after each as it goes on standing there.

## Public API

- `createActorPath(takes, headM, base?, blendS?) -> ActorPath` - `takes` are `{ takeId, startS, lengthS, fromS?, pauses?, leftAtS?, pins?, joint?, asActed?, older?, media, isDraft }` in any order, `base` is that of the actor. `older` is the take that one goes on from, in the scene or not, with its whole recording. Never throws.
  - `fromS` - the second of the scene from which on it is there: `-Infinity` for a take nobody decided about yet, `Infinity` when it never is.
  - `at(sceneS, otherAt?, isStill?) -> { placed, mouth, talk? } | null` - `otherAt(actorId, agoS)` says where those are at whom the figure looks, and since when (`pins.ts`); without it it looks at nobody. `null` before the first take, or when no take ever knew its place. `isStill`: nothing plays, so a look that a pin begins at this very moment is shown finished.
  - `talk` - what the voice does to a figure without mouths (`talk-motion.ts`), while a take is on.
  - `editAt(sceneS, otherAt?) -> { takeId, atS, sceneS, standing } | null` - what a hand on the figure would change: the take that is on or was last, the moment in it, the same in the scene, and how the figure stands there (`Standing`, `pins.ts`).

## Invariants & assumptions

- The figure is there from the start of its first take on, without end. A take that nobody decided about yet (`isDraft`) is also seen before its start.
- After a take it settles within one second into standing about (`idle-motion.ts`), with the quiet moments of all its takes.
- **A take of a led figure that ends or is cropped in the air lets it down** onto the surface below it (`letDown` of `led-figure.ts`), while it settles. A clip that begins in the air begins there: it comes down as it was led.
- What is pinned is laid over all of that (`pins.ts`), also while the figure stands about: a pin may lie before or after its take.
- To its next take it jumps shortly before that begins, or in the pause where that is shorter (`JUMP_S`, 0.6 s, in an arc that rises 0.1 m above the higher end). Where the take begins within 0.1 m it moves there within the last second instead. It is exactly there when the take begins.
- On the way to its next take the head turns by what its last look in the one and the first in the other differ by. That stays the same while it still turns towards somebody, so it never changes the way round.
- A figure that stands about asks the recording for nothing: its first and last pose are kept.
- Where one take ends and the next one begins, the later one counts.
- **A take that goes on from another** begins exactly where that one was cut, as its pins, the base and its own older take put it. Its recording is laid on that one (`joint.ts`), and what the other ended with holds for it too (`pins.ts`).
  - What is left of the difference (how the head was held, how fast the figure went) is made up once, within 0.3 s from its start. For that the older one plays on behind its cut. At a pin that comes sooner it is already there. Its start is where its clip begins: with a `fromS` above 0 the difference is as large as the way that was cut off, and what comes behind the 0.3 s stands where it would without that cut.
  - Without the older recording it stands by its stored joint, and the base takes the place of the pins of the other one.
- **What is cut off a take changes nothing before the cut.** Its pins behind the cut stay with it and were set to a recording that is not played there. After the cut the figure stands about, as high as it was last, and those pins find it standing.
- A take that was `asActed` is not moved by a base that was set in another take.
- A take in which the phone never knew its place is passed over; its voice is heard without a figure.
- **Seconds of the scene are turned into seconds of a recording by `clip-time.ts`**, here and in the modules around this one. Inside a take everything (the recording, its pins, where it is joined) is looked up at the second of the recording. So a rest that is made longer changes when something is seen, and nothing outside of that rest.
- **In a rest that lasts longer than it was recorded** the figure moves as `rest-motion.ts` says: at half its speed at the least, and in a long one it stands about in the middle. **In one that lasts shorter** it plays the end of the rest as fast as it was acted, and what it differs by from where it stood fades out, for a moment also into the speech. The pins of the take are still met exactly. In every rest of a clip its mouth is shut and it does not stretch: what was said there was cropped.
- A clip that begins inside its recording waits as it will begin. What the older take ended with holds from there on, and not from its second 0.
- `at` depends on the second alone.
- **`editAt` gives the exact moment of a pin** that is within 0.05 s, so that a change goes to that pin and is found there again. While the figure is on its way to its next take, that take at its second 0 is what can be changed: a pin of the last one would not hold it any more.

### How long the difference is made up

Tried on a figure that walks at 1.2 m/s and stands, or turns back, in the new take, and on one that holds its head 0.5 rad lower and 0.3 m deeper there. How far the feet go beside what was acted / how fast the head turns / how fast it goes down:

- 0.05 s - 3 to 6 cm / 14 rad/s / 8.7 m/s: a snap.
- 0.15 s - 9 to 19 cm / 5.0 rad/s / 3.0 m/s.
- 0.2 s - 13 to 25 cm / 3.7 rad/s / 2.2 m/s.
- 0.3 s - 19 to 37 cm / 2.5 rad/s / 1.5 m/s.
- 0.5 s - 31 to 62 cm / 1.5 rad/s / 0.9 m/s.
- 0.8 s - 50 cm to 1 m / 0.9 rad/s / 0.6 m/s: it slides on for a step.

A person nods at 2 to 5 rad/s, so 0.2 to 0.4 s are all fit; shorter shows in the head, longer in the feet. This is made-up movement and was not judged on a phone.

## Example

```ts
const path = createActorPath([{ ...take, media, isDraft: false }], size.headM);
const now = path.at(12.5);
```

## Tests

- `actor-path.test.ts` - a take with a rest that is longer than it was recorded, its pins, its mouth, how it stretches, how it stands in a long one, and one that goes on from it, also over any rests; a rest that is shorter, with any pins in and beside it, one that goes on from it, a clip that begins in it; a take that begins inside its recording; first take, after the last one, long and short pauses, takes that touch, a take that begins where the figure stands, a base, a pin in the pause, a take nobody decided about, a phone without a place, a take that goes on from another (pinned, after a base, with its own pins, a chain of three, the older one gone), a take cut before one of its pins (also while it was lowered), one acted where the base had put the figure, what a change would change and where, a look at a pin while nothing plays.
- `actor-path.led.test.ts` - a figure that was led, at three frame rates and four room heights: cropped at every tenth of a second, begun in a flight, gone on from at any moment, a rest around and within a flight, pins and a base.
- `actor-path.property.test.ts` - nobody sees where one take ends and the one that goes on from it begins, for any two recordings, pins and base; the same whatever was asked before; no snap at any joint, neither of the feet nor of the head, for any takes with any pins that look at one who comes on at any second.
