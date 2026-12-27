# script-take.ts

## Purpose

What a take stores of a run through a script. One tape runs the whole time, so failed tries and long waits are on it too. They are left out by rests that last another time than they were recorded (`clip-time.ts`); the tape is never cut.

## Public API

- `spokenOf(run, ending = "all") -> SpokenTake`
  - `lines` - `SpokenLine[]`, the own lines that play, in seconds of the tape.
  - `fromS` - the second of the tape with which that clip begins. It has to be given to the clip, or its rests are elsewhere.
  - `rests` - `{ fromS, toS, lengthS }[]`, the `pauses` of the clip. Empty when nothing was waited for or repeated.
  - `lengthS` - how long that clip lasts, to the end of the last own line. The caller has to end it there: behind it the tape may hold a try that counts for nothing.
  - `newer` - later tries of lines that play with an older one, see below.
  - `leftOut` - lines that were said and do not play at all.
- `TakeEnding` - `all` or `newest`, see below.
- `heardOf(run, ending = "all") -> HeardLine[]` - for each recorded line of the others that was heard: `lineId`, `actorId`, `atS` (seconds after the start of the clip), `lengthS` (of all its recording).
  - A voice that an own line cut into is there also when the run was stopped, over or went back before its end, with `isHalf: true`: the own line lies over it, so the scene needs it. Whoever wants only what was heard to its end leaves these out. Any other voice that was stopped is not there at all.
  - `isHalf` needs the second of the stop. An `end` without `now` while the voice sounds cannot tell it.
- Neither throws, and both answer at any moment of a run.

## Method

- **Which try plays.** Of the last line that is kept the newest one, of every other the last one before the next line began. So they are in the order of the script on the tape too. In a run that was gone through to its end these are the newest of all.
- **A half line** (`isHalf`), which was begun and left, plays when it is the last one, but not where a newer line would have to play with an older try for it. Then it is in `leftOut`.
- **Failed tries** are left out from the end of what was heard before them to the start of the try that counts.
- **Waiting** is quiet: while somebody speaks nothing is left out. Quiet of more than 0.45 s lasts 0.4 s (`NATURAL_S`); shorter quiet stays as it was, since nobody hears the difference. A line that nobody has recorded counts as spoken, so there is room for it.
- **The wait before the first voice** is no rest that is made shorter: the clip begins that much later on the tape. A figure would otherwise glide in from where the actor stood when the tape began. What is left of the wait is a rest of the length it was recorded with, so a knock in it is not heard. At the end nothing of the kind is needed: the clip ends with the last own voice, and no rest lies behind it.
- **What was heard keeps its pace.** A rest reaches from one voice to the next, also to those of others, so the movement while listening fits what was heard.
- **A line that cut in** lies over the voice as it did on the tape. When it came only after that voice had ended, the quiet between them is a wait like any other.

## Invariants & assumptions

- `now` of every action was the second of the tape, and the tape ran on in every pause of the run.
- What plays by `clip-time.ts` is each own line of `ownKept` once, whole and in order, but for those in `leftOut`.
- A rest lasts at least 1 ms: one of no length cannot be played.
- **One clip cannot play the tape in another order.** Who goes back, says a line again and stops before the lines behind it are said again too, has a new early line behind old later ones. One of two things has to give way, and the caller chooses:
  - `all` - all lines play, with older tries where the new ones do not fit. The new ones are in `newer`.
  - `newest` - the clip ends behind the line that was said last. The older lines behind it are in `leftOut`, and `newer` is empty.
- **A page can tell this before the stop:** there is a choice exactly while `newer` of `all` is not empty. Then `newer` are the lines that would play with older tries, and `leftOut` of `newest` those that would fall away. To count what is being said just now too, ask for the run after `reduce(run, { type: "end", now, voice })`; the run itself does not change.
- The rests are measured between the spans that `voice-span.ts` gives. These hold up to 0.15 s before and 0.2 s after a voice, so from voice to voice a shortened rest is heard as 0.4 to 0.75 s.
- `by` is always `tap`: a stop is one too.
- `words` are the text of the line as it was acted, notes included, to compare with the script.

## Example

```ts
const { lines, fromS, rests, lengthS } = spokenOf(run);
const clip = { startS, fromS, lengthS, pauses: rests };
for (const { lineId, atS } of heardOf(run)) place(lineId, startS + atS);
```

## Tests

- `script-take.test.ts` - examples for waits, repeats, cut-ins, tries that are out of order, both endings, half lines, a late start and voices that were stopped below an own line; for any run and both endings each kept own line once or told as left out, whole and in order, no long quiet, no two voices of others over each other, and each overlap as it was; no rests without a wait and a repeat.
