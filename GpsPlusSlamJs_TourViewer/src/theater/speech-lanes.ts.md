# speech-lanes.ts

## Purpose

What can be taken hold of in a play: for each actor its speeches in the order in which they are heard, across all of its takes, and the rest before each. Pure; it knows no sound and no page.

## Public API

- `SpeechBlock` - `{ fromS, toS }`, something that is said, in seconds of the recording, with `ROOM_S` (0.1 s) of quiet at each end. `SpeechBlocks` - those of some takes by `takeId`; `null` for one whose sound cannot be read. They come from `speech-blocks.ts`.
- `EditedTake` - a take with its times, `pulledAtS` (see `theater-document.ts.md`), `shownS`, how much of it is seen now, and `waits` for the one that waits for its decision. `takesToEdit` of `theater-document.ts` makes them.
- `lanesOf(takes, blocks) -> Lane[]` - `{ actorId, speeches, takes }`, one for each actor with a take, in the order of `takes`.
  - A speech is `{ takeId, index, at, len, from, cutA, cutB }`: `at` and `len` in seconds of the scene, `from` the second of its recording, `cutA` and `cutB` what was cropped at its start and end. `takeId` and `index` name it (`SpeechId`).
  - `takes` are `{ takeId, at, len, isRead }`: what is seen of each take. `isRead` is false where nobody knows what is said in it; it has no speeches then.
- `pauseOf(lanes, speech) -> { pauseS, from, to, after } | null` - the rest before a speech, from voice to voice, and whose voice was the last one; `pauseS` is below 0 where they talk at once. Before the first speech it counts from second 0 and `after` is `null`. Of several that begin at once, but for the rounding of a sum, the rest belongs to the one in the first lane. `null` for a speech that is in no lane.
- `isCropped(take, blocks) -> boolean` - whether words of it were cropped. Without `blocks` only a rest that lasts as long as it was recorded tells, since nothing but a crop makes one: `false` is no proof then.
- For `speech-moves.ts` only: `piecesOf(take, blocks)`, which also has the speeches that are not shown now, `lastSecond(take)`, `endOf(take)`, `ROUNDING_S`.
- None throws.

## Invariants & assumptions

- **A crop is no field.** It is what a silent rest of the take covers of a found speech, and `cutA` and `cutB` are worked out from that. So a crop can always be taken back, also after the scene was closed.
- A speech is as long in the scene as it was recorded: rests lie only between speeches, and in what was cropped.
- What is left of a speech when it is no more than its room is none: there is no word in it.
- Where the waiting take would cut an older one in the middle of a speech, the speech ends there. That is no crop: `cutB` is 0. Where only the room of the speech is left before the cut there is none, within what a sum of seconds may be off. A take that would be replaced has no speeches here.
- The number of a speech counts those of its take that are shown. It is the same before and after a move or a crop.

## Example

```ts
const lanes = lanesOf(takesToEdit(document), player.speeches());
pauseOf(lanes, { takeId, index: 1 })?.pauseS;
```

## Tests

- `speech-lanes.test.ts` - several takes in one lane, one that cannot be read, crops, a cut and a replaced take while another waits, the rest before a speech, whether words were cropped, and over any play the same rest as on the prototype page, whose `edit.js` is run in the test.
