# rest-motion.ts

## Purpose

How a figure moves in a rest that lasts another time than it was recorded. Stretched over all of a longer one, a step of half a second would become slow motion; squeezed into a shorter one, eight seconds of standing about would become a twitch.

## Public API

- `stretched(s, nowS, wasS, standS?) -> { takeS, still }` - what is seen `s` seconds into a rest that lasts `nowS` and was recorded with `wasS`; it stands at `standS`, in the middle unless given.
- `restAt(pauses, t, marks?, standOf?) -> { takeS, still } | null` - the same for a second `t` of the recording, as `clip-time.ts` counts it; `null` outside of every rest. `marks` are seconds at which exactly that second has to be seen.
- `inRests(placedAt, { pauses?, fromS? }, marks?) -> (t) => { placed, still }` - a recording as it is seen in the rests of its clip and right behind them. `actor-path.ts` and `joint.ts` both use this one. `placed` is `null` where the recording has none.
- `takeS` is the second of the recording whose movement is seen, `still` from 0 to 1 how much the figure stands about instead (`idle-motion.ts`).
- None throws.

## Invariants & assumptions

- Up to twice its length a rest is stretched evenly. In a longer one the figure moves at half its speed at the least, comes to rest within at most 1 s, stands in the middle, and moves on to where the recording goes on.
- **A led figure is never held within a flight.** Where it flies in the middle of a longer rest it stands at the nearest moment on the ground instead, before the jump or after it, looked for up to 3 s away.
  - Where that moment lies in the rest, at least 0.1 s from its ends, the recording is stopped there.
  - Else the rest is in the air, or nearly: while it comes to a stand the figure goes over to how it stood at that moment, and back. Without any such moment it stands on the surface below it.
  - One that is carried is held where the hand held it, also one that is just falling off something.
- **Of a shorter rest only the end is seen, at the speed at which it was acted:** `toS` less what is left of the rest. What the figure differs by from where it stood at `fromS` fades out as at a cut (`FadingCut` of `soft-cut.ts`): place, height, turn and tilt.
  - Once that is over it is what was recorded, to the last bit. It is over within the longest of 0.4 s, 1.5 times the rest (for a long way) and 1.2 s (for a large turn), counted from the start of the rest in seconds of the scene. So a longer rest soon behind it does not hold the figure half turned: it goes on fading there while the movement slows down. It goes on into the speech for at most half as long as the rest lasts, or until 1.2 s after the rest began, whichever is later. A pin in the rest starts it anew, so with one it may be up to 1.2 s behind the rest.
  - From one mark to the next each part is a shorter rest of its own, and all is over at the mark, also at one that comes soon behind the rest. There the figure is where it was recorded, to the last bit.
  - A clip that begins in such a rest begins as it was recorded there, and what lies before its start is not gone over from.
- **Only what is seen changes, not the time.** Every second of the scene still has exactly one second of the recording (`clip-time.ts`), and pins and joints are kept by that.
- **The pins of a take are its marks**: a figure is exactly where it was put at the moment of a pin, and in a longer rest stands between two of them. So a rest that is made longer moves nothing outside of it.
- It never goes back, and begins and ends as recorded.
- The values for longer rests are those of the prototype in `public/prototypes/theater-pauses/`.

## From which shortening on

From the very first: there is no threshold. Measured over made-up movement (all 25 pairs of the five motions of `synthetic-head-motion.ts`; four ways within the rest, 0 to 3 m and 0 to 180 degrees; two moments), 60 pictures a second. The largest step between two pictures, middle / worst, for a rest of 3 s:

| part left | hurried through, cm | its end, cm | hurried through, degrees | its end, degrees |
| --------- | ------------------- | ----------- | ------------------------ | ---------------- |
| 0.05      | 16 / 49             | 6.2 / 23    | 15 / 31                  | 4.3 / 6.6        |
| 0.1       | 8.3 / 25            | 5.5 / 20    | 7.6 / 29                 | 4.1 / 6.7        |
| 0.2       | 4.2 / 13            | 2.8 / 10    | 4.9 / 25                 | 4.3 / 8.0        |
| 0.5       | 2.1 / 5.0           | 3.0 / 4.4   | 3.8 / 12                 | 4.4 / 8.3        |
| 0.7       | 2.1 / 3.6           | 2.3 / 5.3   | 3.8 / 8.8                | 4.2 / 7.4        |
| 0.9       | 2.1 / 2.8           | 2.0 / 4.0   | 3.8 / 6.9                | 3.8 / 6.2        |
| 1         | 1.9 / 2.5           | 1.9 / 2.5   | 3.8 / 6.2                | 3.8 / 6.2        |

- The turn is calmer at every length. The way is calmer up to about half; above that a way of 3 m is up to 1.7 cm a picture faster at its fastest, since it is made up at the pace of a walk.
- **A threshold is what would be seen while the rest is pulled.** At a fixed moment in the rest the picture changes, for each 10 ms that it is pulled, by at most this (rests of 3 and 8 s, a way of 0 to 3 m, 0 to 180 degrees):
  - hurried through at every length: 4.7 cm, 13 degrees.
  - a hard change at half: 122 cm, 117 degrees. That flashes.
  - going over between 0.55 and 0.5: 19 cm, 19 degrees; between 0.6 and 0.5: 9.3 cm, 15 degrees; between 0.7 and 0.5: 5.4 cm, 12 degrees; between 0.8 and 0.5: 4.0 cm, 9.3 degrees.
  - **none (this one): 4.0 cm, 7.0 degrees.** Less left out is a smaller difference, down to nothing.
- The verdict would turn if a rest that is a little shorter had to show all that was acted in it: then going over between 0.8 and 0.5 is the next best.

## Cost

Six figures with 60 rests of 8 s in 0.4 s each: 0.008 ms a frame against 0.006 ms with rests as recorded, with 60 pins each 0.019 against 0.016 ms. The ways of all six are made in 5 to 10 ms, against less than 2: once, and at each step while a rest is pulled.

## Limits

- **Who turns by more than half round within the rest** changes the way round while it is pulled: there is one length at which the picture at a fixed moment flips, by up to 117 degrees. In a play nothing of it is seen. Which way is shorter has to change somewhere.
- A clip that ends while the difference still fades leaves the figure standing where it was seen last, not where it was recorded.
- A pin that is set while the difference fades is set to where the figure was recorded, as in a longer rest.
- No recording of a person was used, and nobody judged it on a phone.

## Example

```ts
restAt([{ fromS: 3, toS: 4, lengthS: 12 }], 3.5); // { takeS: 3.5, still: 1 }
```

## Tests

- `rest-motion.test.ts` - examples, marks, the same as the prototype for any longer rest, no jump and no way back; a shorter rest: its end, no twitch, even while it is pulled, for any rests and marks exact at the marks and behind it, no jump, and nothing changed where no rest is shorter.
- `actor-path.test.ts` - both as they are seen, with pins and with a take that goes on from the middle of such a rest.
- `actor-path.led.test.ts` - rests around and within the flights of a led figure.
