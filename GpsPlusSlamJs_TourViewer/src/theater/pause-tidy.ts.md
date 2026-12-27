# pause-tidy.ts

## Purpose

Which pauses of a play are too long, and the times of its takes once all of them are short. Pure: it stores nothing.

## Public API

- `tidyOf(takes, blocks) -> { pauses, times }` - `pauses` are those that change, in the order in which they are heard: `{ speech, fromS, toS }`, the speech behind the pause, how long it is and how long it becomes. `times` are the other times of the takes, as those of `moveOf`. Both are empty when nothing is too long. `takes` are those of `takesToEdit` while none waits.
- `withMark(takes, blocks, speech, times)` - the `times` of a move by hand, which also say in `pulledAtS` that the pause before `speech` was made by one.
- `LONG_S` - 0.7 s: a longer pause is too long.
- None throws.

## Invariants & assumptions

- A pause is counted from the last voice of anybody to the next one (`pauseOf`). One longer than 0.7 s becomes 0.4 s, and all that follows comes earlier with it. That is a move of the speech behind it, by the rule of `speech-moves.ts`.
- **What follows a pause comes earlier as one.** So no other pause changes, every overlap stays as it is, the order stays, and a second run finds nothing.
- The time before the first speech and after the last one stays.
- **A pause in which a take plays whose sound cannot be read is left:** somebody may speak in it, and coming earlier would put others over that voice.
- The cost grows with the square of the speeches, for each move is worked out in the whole play: 72 ms with 100 speeches and 1.5 s with 400 on a desktop computer. It is unmeasured on a phone.
- A pause can stay longer than 0.4 s where a take in which nobody speaks begins inside of it: nobody comes on before a figure that came on earlier. `toS` says what is reached. What would become shorter by less than 0.05 s is left.
- **A pause that somebody made by hand is left.** The rests that a move writes do not tell which that is: one pull also changes the rests of all others who are on, and a take that begins later is moved without any rest. So a move notes the start of the pulled speech in its take: a cut that shortens the speech from behind leaves the mark in it. What that cannot tell:
  - only the speech that was pulled is noted. Where a move of it changed the pause before somebody else, that one is no pause made by hand.
  - it stays noted when it is pulled back to where it was, or when others are moved or deleted around it.
  - a pause that a crop left is none that was made: it is shortened.
  - where two begin within 0.3 s of each other the pause before them counts as made when either was pulled.
- Whether a figure moves much in a pause is not asked. It moves as much faster as the pause gets shorter.

## Example

```ts
const { pauses } = tidyOf(takesToEdit(document), page.speeches);
```

## Tests

- `pause-tidy.test.ts` - the limit, a cut-in that stays, a pause made by hand in a take and before one, a crop, a silent take in the way, and a take that waits.
- `pause-tidy.property.test.ts` - over any play that was moved and cropped: no pause longer, no overlap and no order changed, no second change, and an undo that gives the play of before.
