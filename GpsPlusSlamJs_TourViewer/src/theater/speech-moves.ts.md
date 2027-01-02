# speech-moves.ts

## Purpose

What happens to the times of all takes when one speech is moved or cropped. It is the rule of the prototype page `theater-timeline-2`, for actors with several takes. Pure: it gives other times and stores nothing.

## Public API

- `moveOf(takes, blocks, { speech, byS, nearS?, only? }) -> Moved` - moves a speech with all that begins together with it or later; with `only: true` just with what the same actor says later.
  - `byS` is by how much it was possible. `stoppedBy` is the actor that allowed no more, or `null`; `passes` says that it did because its speech would no longer have been the earlier one.
  - Within `nearS` seconds of a rest of `NATURAL_S` (0.4 s, from voice to voice) it goes there instead, and `isNatural` is true.
  - `times` is `{ takeId, from, to }` for each take that changes, `from` and `to` being `{ startS, lengthS, pauses?, pulledAtS? }`. A move leaves `pulledAtS` as it is; `withMark` of `pause-tidy.ts` adds to it.
- `cropOf(takes, blocks, { speech, end: "start" | "end", byS }) -> { byS, times }` - moves one end of a speech. `LEAST_S` (0.3 s) of it stay.
- For `pause-tidy.ts`: `NATURAL_S`, `TOGETHER_S`, and `timesOf(take)`, the times of a take without the rest of it. For `script-times.ts` also `withGap(pauses, was, gap, blocks)`, the rests of a take with `gap` in place of `was`.
- `takes` are those of `takesToEdit`, `blocks` those of `speeches()`. For a speech that is not there, or a `byS` that is no number, nothing changes: `byS` is 0 and `times` empty. None throws.

## Invariants & assumptions

- **No recorded second changes**: not `fromS`, not a pin, a joint, a line or `leftAtS`. A take begins at another second, a rest in it lasts another time, and with that it is longer or shorter.
- What moves: the speech and what follows in its lane; of the same actor's other row (the takes that the waiting one is laid over) what begins later; of the others also what begins up to 0.3 s before it, since it belongs together with it. All of it moves by the same time.
- **A take that has begun before the last speech that stays runs already**: it stays, and its next rest becomes longer or shorter. One that begins later begins at another second.
- **With `only`** the takes of others stay as they are, and do not count: the speech may come to lie before or over what others say. What the same actor says later moves along, in later takes too, and in both of its rows while a take waits. So it never talks over itself.
- What stops a move towards the start:
  - less than 0.1 s after the last speech of the same actor. Different actors may talk at once.
  - a speech that began before the moved one and stays would no longer begin before it. One that belongs together with it goes along instead.
  - the start of a take that stays: a millisecond of the quiet before its first word is left.
  - of a take that the waiting one cuts, `LEAST_S` (0.3 s) stay, counted from where it begins after the move. Were less left, it would not be cut but replaced whole, and past its start nothing would cut it: words that nobody heard any more would be back. This holds also when the actor has an earlier take.
    - One that is cut before its first word comes along, so a pull there and back ends where it began. It does not always go the whole way: it stays when it has begun already, it stops at the start of the scene and at what is before it, and its quiet may give way to that of an earlier take. So the limit is searched for with the rule that moves it, by halving, and is exact to far less than `ROUNDING_S`. At its stop a take has just enough left, and after a move a rounding less. So what is already missing, below `ROUNDING_S`, may be missing elsewhere, too: else the way back to the stop would be shut. A take that has just enough may lose a nanosecond, once: a key that is held at the stop takes no more.
  - the start of the scene; and an hour towards the end.
  - Two that were recorded nearer than that are not moved nearer, and do not come so near again.
- **The quiet at the end of a take and at the start of the next one give way alike** when their speeches come so near that not both fit. They come back to their recorded length when there is room again.
- A take of which nobody knows what is said in it, or in which nobody speaks, moves as a whole, when it begins later. Nothing passes its beginning.
- What the waiting take hides moves too, so that all fits when that one is dropped. It stops nobody where nothing that is seen follows it, and then moves as far as it can. Where a take that is seen follows, it stops a move only by what is before it in its own row: it may lie under the waiting take, wherever that one ends.
- **A crop is a rest that reaches into the speech**, as long as it was recorded, and rests are silent. So nothing else moves, what is left is heard when it was heard before, and the format of a play needs no field for it. The rest goes again when nothing is cropped any more and it lasts as long as it was recorded.
  - Of a crop whose rest was moved a millisecond stays: the rest has to be somewhere in the recording.
- Moving there and back gives the takes as they were recorded, up to a millionth of a second. In a play that was worked on already the speeches come back to their places, and a quiet that had been pulled may be shared out otherwise.

## Example

```ts
const { byS, times } = moveOf(takesToEdit(document), blocks, {
  speech: { takeId: "take-2", index: 0 },
  byS: -1.5,
});
```

## Tests

- `speech-moves.test.ts` - an answer that is pulled into the end of another speech, there and back, each limit, the natural rest, one actor alone, two takes of one actor that touch, a take that cannot be read, takes that the waiting one hides, one that the waiting one cuts (what is left of it, and there and back with it), and crops at each end.
- `speech-moves.property.test.ts` - over any play and any row of edits, half of them with a take that waits: the same as `pauses.js` and `edit.js` of the prototype pages, which are run in the test; there and back; all later ones alike and no earlier one; nobody else where one actor moves alone; nobody over itself; no speech lost; read back equal; undone and done again to the last bit; and what is seen stays when the waiting take is kept.
