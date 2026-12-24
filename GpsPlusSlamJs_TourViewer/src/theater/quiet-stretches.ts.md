# quiet-stretches.ts

## Purpose

Finds the moments of a take in which its figure stands and says nothing. After its take the figure goes on with them (`idle-motion.ts`), so it stands as its own actor stood.

## Public API

- `quietStretches(track, loudnessAt, lengthS, limits?) -> QuietStretch[]` - the longest first, at most `MOST_STRETCHES` (3), none longer than 8 s. `loudnessAt(t)` is the voice from 0 to 1, or `null` when it cannot be read: then there are none, as nobody knows where the figure speaks. Never throws.
- `QuietStretch` - `{ fromS, lengthS, at(t) }`. `at` gives a `HeadOffset`, `t` counted from the start of the stretch and held to its length.
- `HeadOffset` - `{ x, y, z, yaw, pitch, roll }`, metres and radians. Place and yaw are about the middle of the stretch, as if the head looked along -z there. Pitch and roll are against level: they are how the actor holds the head.
- `QUIET` - the limits below.
- `turnsOf(rotation)`, `mixOffsets(a, b, k)`.

## Invariants & assumptions

- A stretch holds no gap of the track, no word, and nothing within 0.2 s of a word. What a word is, is what opens the mouth (`voice-loudness.ts`).
- Within it the head stays inside a box: each turn within `turnDeg`, each side within `moveM`, the height within `riseM`.
- The head is looked at every 0.05 s. A stretch starts at every fourth look or right after a cut, so one may be found up to 0.2 s too short. Of a take of 180 s that takes about 0.1 s on a desktop.

### What the limits were tried on

Tracks of 20 s at 30 frames a second: the five motions of `synthetic-head-motion.ts`, nods of 5 degrees, and a person who stands and sways 2 cm, turns 5 degrees and nods 3 degrees, once to four times as much. In each line only one limit is changed.

- With all four as they are: none of the five motions holds a stretch, all four ways to stand do. The strongest sway is cut into pieces of 3.3 to 3.7 s.
- `shortestS` (3 s): at 1 s pieces of looking around (1.2 s) and leaning (1.7 s) come in, at 1.5 s leaning only, from 2 s on nothing. 4 s loses the strongest sway, 6 s also the next.
- `turnDeg` (25): 10 loses sway of twice the size, 15 of three times. 40 and 60 let no motion in.
- `moveM` (0.12): 0.05 loses sway of three times the size. 0.2 and 0.3 change hardly anything.
- `riseM` (0.04): 0.02 loses nods of 5 degrees and sway of three times the size. 0.05 to 0.12 change nothing.

So every limit lies in a range where a value half as large again changes nothing that matters. All of this is made-up movement: how people stand with a phone in the hand was not measured.

## Example

```ts
const [longest] = quietStretches(track, (t) => voice.at(t), lengthS);
longest?.at(1.5).pitch;
```

## Tests

- `quiet-stretches.test.ts` - standing, words, a voice that cannot be read, each of the five motions, a lost phone, a turn, a pause in the frames, the longest three, the end of the take, a track without a pose.
