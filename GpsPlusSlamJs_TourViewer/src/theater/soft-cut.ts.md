# soft-cut.ts

## Purpose

Lets a figure go over a cut in its recording so softly that nobody sees it, and finds the two moments at which a cut is seen least.

## Public API

- `softCuts(placedAt, cuts, headM, settings?) -> (t, clockS?) => placed` - the figure at each second of the **recording**, as before; only what comes after a cut is changed. Never throws.
  - `cuts` are `{ fromS, toS }` in their order: the last recorded second seen before the cut and the first one behind it.
  - A `FadingCut` has `quietS` too, how long nobody speaks behind it, and may have `atS` and `untilS`, the seconds at which it begins to fade and by which all is over. Its place fades out whole, and nothing is moved for good.
  - `clockS` is for a recording that does not play evenly (`rest-motion.ts`): the figure is that of `t`, and what fades does so by this clock. `atS` and `untilS` are seconds of it. Without it the recording is the clock.
  - Without a cut it returns the very function it was given. A cut that leaves nothing out is none.
- `chooseCut(placedAt, before, after, headM, settings?) -> Cut | null` - `before` is the silence after the last sentence that is kept, `after` the one before the sentence that is said again. `null` when a silence ends before it begins.
- `silenceAround(loudnessAt, t, { mostS?, nearS? }?) -> Silence | null` - for those two silences. `null` when somebody speaks at `t`.

## Method

- **The later movement plays from its start, and the difference to the earlier one fades out** (inertial blending). The difference begins with the speed it had, so neither place nor speed jumps, and it is gone after `blendS`. It needs nothing of the recording behind `fromS` but 0.05 s.
- **The turn is split:** about the vertical, and the rest about the head's own axes. So a figure that turns round stays upright on its way. Half round, it goes on the way it was turning.
- **Place: a small part fades, the rest is joined.** Up to 7 percent of the height of the head (9.5 cm for the king, 1.7 cm for the squirrel) fades out. By what is beyond that, everything that follows is moved, as `joint.ts` does. At the next cut it is measured anew against where the actor really stood, so nothing adds up, and each cut brings the figure up to 9.5 cm back.
- **Turn, tilt and height always fade, and are never joined.** A figure that stays turned by 90 degrees speaks to the wall for the rest of the scene, and all its later ways lead elsewhere.
- Of a figure that was led the surface below it and its squash fade with the place, each from its difference alone.
- **0.4 s, longer for large turns:** 0.59 s for 90 degrees, 1.18 s for 180.

- **A `FadingCut` moves nothing:** `rest-motion.ts` uses it where a rest was made shorter. A way takes 0.4 s (`blendS`), or longer at the pace of a walk (`wayRate`), but then no longer than 1.5 times `quietS`; so with little quiet it still takes 0.4 s. In that time its fastest moment is at most as fast as an even walk over all of it that is hurried through within `quietS`. Only `untilS` makes it shorter than all this, with no limit: when somebody speaks 0.05 s after the cut, all of the way is gone in 0.05 s.

## What the player has to do

- Where the media of a take are made ready (`pathTakeOf` in `scene-player.ts`), after the correction of the movement: `media = { ...media, placedAt: softCuts(media.placedAt, cuts, headM) }`, once for each take, list of cuts, correction and figure. Keep the object: the ways of the figures are made anew for another one. `headM` is that of `characterOf(libraryId).size`.
- Then ask it every frame for the recorded second that plays, as now. `clip-time.ts` must leave out `fromS` to `toS`, and pins and joints stay on top.
- One recording with cuts must be **one** take. Were its parts takes that go on from each other, `actor-path.ts` would fade over the same place a second time (its 0.3 s).
- When a cut is made (once, stored with the take): `silenceAround` at a moment in each of the two pauses, then `chooseCut` with the pause that is wanted. The sound is cut at the same two seconds.
- The figure is not told to `jump()` at a cut.
- The list of quiet moments (`TakeMedia.quiet`) may hold some that were cut out. That is harmless: they are only stood in.

## Numbers

Made-up movement, 60 pictures a second: all 25 pairs of the five motions of `synthetic-head-motion.ts`, 16 pairs of moments, 0 to 1 m and 0 to 180 degrees (16 800 cuts). Each cell is the middle / the 95th of 100 / the worst.

What the actor does without a cut, at most: 2.1 cm and 6.2 degrees from picture to picture (1.2 m/s, 374 degrees a second), 28 m/s² and 9300 degrees/s².

| way                   | step, cm        | step, degrees  | push, m/s²        | feet beside what was acted, cm |
| --------------------- | --------------- | -------------- | ----------------- | ------------------------------ |
| hard cut              | 23 / 100 / 101  | 60 / 180 / 180 | 900 / 3600 / 3700 | 24 / 100 / 100                 |
| cross fade, 0.4 s     | 2.1 / 6.5 / 9.7 | 5.9 / 16 / 180 | 26 / 39 / 59      | 26 / 102 / 120                 |
| holding still, 0.4 s  | 2.1 / 6.3 / 9.2 | 5.7 / 11 / 11  | 33 / 52 / 80      | 25 / 101 / 107                 |
| **fading (this one)** | 1.8 / 2.7 / 3.8 | 4.4 / 8.0 / 12 | 18 / 28 / 44      | 10 / 21 / 35                   |

Most of the gain in place comes from joining. With the same joining and the same times for all three:

- **Cross fade:** up to 60 degrees as good, and calmer when a nod is cut at its fastest (6.2 against 7.4 to 8.2 degrees in the 95th of 100). From 90 degrees on the short way between the two movements changes sides while they go on: the figure snaps by 24 degrees at worst for 90, 130 for 150, 177 for 180. It also shows the start of the try that failed.
- **Holding still:** never turns faster than the actor, but stops harder (39 to 58 m/s² against 28 to 29), and its feet go further beside what was acted for large turns (50 to 61 cm against 25 to 27). The head stands still while the first words are heard.

### Which difference looks hasty in 0.4 s

The turn is fastest in its middle, 1.5 times its mean: 3.75 degrees a second for each degree.

- From 25 degrees on it is faster than the calm look from side to side (95 degrees a second).
- **From about 60 degrees on** faster than 229 degrees a second (`turnRate`), and it is given more time.
- From 100 degrees on faster than the fastest nod (374).
- A way of 9.5 cm is at most 0.36 m/s fast, as the lean to the side is (0.39). 10.4 cm would pass it.
- So with a pause of 0.2 s the first 0.2 s of a word are reached into, and with a turn of 180 degrees up to a second.

### Where to cut

225 pairs of silences and two differences, against the middle of the pause:

| pause, s | turn at the cut, degrees (middle) | place, cm (95th of 100) | step after fading, cm (95th) | step, degrees (95th) |
| -------- | --------------------------------- | ----------------------- | ---------------------------- | -------------------- |
| 0.2      | 34 -> 30                          | 52 -> 34                | 3.2 -> 3.1                   | 7.9 -> 7.1           |
| 0.4      | 32 -> 26                          | 40 -> 31                | 3.2 -> 2.6                   | 7.5 -> 7.2           |
| 0.7      | 31 -> 22                          | 53 -> 30                | 2.8 -> 2.3                   | 7.8 -> 7.1           |
| 1        | 29 -> 22                          | 70 -> 34                | 2.4 -> 2.2                   | 8.1 -> 7.1           |
| 1.5      | 34 -> 25                          | 103 -> 53               | 2.2 -> 2.2                   | 8.0 -> 7.2           |

- **Alone it gains little:** the turn at the cut is a tenth to three tenths smaller in the middle case, and its mean only 2 to 6 percent (0.2 to 1 s). With 1.5 s it is even larger, since places and speeds count too. It does not replace the fading.
- It pays where a sentence is repeated much alike: then the moment at which both are the same is found.

### The values, and where the verdict would turn

- `blendS` 0.4: 0.2 to 0.6 differ by little for 10 degrees. At 0.2 a turn of 60 degrees is faster than any nod (7.6 degrees a picture in the middle case against 4.9). From 0.8 on a figure that walked before the cut glides on for up to 34 cm.
- `turnRate` 4 rad/s: 2 to 6 stay near what the actor does. 8 passes the fastest nod for 90 degrees and more.
- `longestS` 1.2: with 0.8 a half turn is as fast as 355 degrees a second and still below the fastest nod. 1.6 changes nothing.
- `slidePart` 0.07: 0 would never bring a figure back, 0.1 is faster than the lean (0.51 m/s). 1 lets the feet glide by 50 cm. The choice rests on the lean: against a walk (1.2 m/s) it could be 0.23.
- `wayRate` 1.2 m/s, only for a `FadingCut`: from 0.4 to 1.6 the steps are about the same (a rest of 3 s in 1.2 s: 2.1 to 3.6 cm in the middle case, 5.2 at worst). 2.4 gives 4.9 and 6.4 cm. Without it, so with 0.4 s for each way, it is 5.0 and 16 cm.
- The other times for a `FadingCut` (rests of 3 and 8 s, of which 0.4 to 1.2 s are left): `blendS` from 0.2 to 0.8 changes the largest turn between two pictures by 1 degree or less in most cases, and 0.4 goes on into the speech for less than more would. `longestS` from 0.8 to 1.6 changes hardly anything.
- `speedS` 0.1: 0.02 to 0.2 give the same in the middle case, also with a hand that shakes (1.5 mm, 0.4 degrees). At 0.2 the hardest push grows by a tenth.
- `mostSpeed` 3 m/s, `mostTurn` 12 rad/s: a phone that finds its place just before the cut jumps. Without the limits the feet are thrown up to 82 cm, with them 27; half of both would take a fast nod for a jump.
- `turnPart` 0.17, `stepS` 0.02: 0.05 to 0.6 and 0.01 to 0.08 change hardly anything.
- `spareS` 0.1: the pause may be so much longer or shorter. 0 gains a little less, 0.2 a little more.

## Invariants & assumptions

- **Behind a `FadingCut` that is over it is what was recorded, to the last bit,** place included.
- **One take without a cut is what was recorded, to the last bit.** So is everything before the first cut, and turn and tilt once a cut is over.
- It depends on the second alone: a moment looks the same however one comes to it.
- A cut may follow while the one before is still fading.
- A figure whose place is not known on one side of a cut is left as it is there.
- A chosen cut never leaves the two silences it was given. Whether these hold a word depends on the voice that was measured: a word that is softer than what opens the mouth counts as silence, and `nearS` (0.06 s) is all that is kept off the words.

## Limits

- **No recording of a person was used.** How people stand, repeat and turn between two tries is not measured, and nobody has judged it on a phone.
- A jump of the recording itself (a phone that finds its place again) stays when it lies outside of what is cut out. When it falls into the fading it is seen: up to 25 cm in the tries.
- A figure has no legs: a joined place is no step. Where the actor really went elsewhere between two tries, the figure stays beside that place, by up to the way they went.
- A turn of 90 degrees and more is seen, as a turn. It is not seen as a cut.

## Example

```ts
const before = silenceAround(voice.at, endOfGoodSentenceS + 0.1)!;
const after = silenceAround(voice.at, repeatS - 0.1)!;
const cut = chooseCut(media.placedAt, before, after, headM)!;
const placedAt = softCuts(media.placedAt, [cut], headM);
```

## Tests

- `soft-cut.test.ts` - no jump for differences up to 1 m and 180 degrees, the other two ways, gliding feet for a large and a small figure, the time of a turn and its way round, cuts that follow at once, many cuts, ways that fade out whole and in which time, a phone that jumps, an unknown place; where to cut, and silences.
- `soft-cut.property.test.ts` - the same function and the same bits without a cut, nothing changed before one, no jump at it, nothing moved behind one that fades out whole, never outside of the silences.
- `src/test-support/cut-measure.ts` measures for both. `soft-cut.html` shows it.
