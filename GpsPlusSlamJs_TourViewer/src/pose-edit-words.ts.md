# pose-edit-words.ts

## Purpose

The sentences of an item's pose edit in AR, one row per way to edit it. The flow that writes a pose (`object-editing.ts`) is one for the ring's button and the fingers; only its words differ, and they are here.

## Public API

- `PoseEditKind`: `ring` (the list's "Move to the ring"), `move`, `turn`, `lift` (a finger's).
- `POSE_EDIT_WORDS`: per kind the busy label, the step's name, the outcomes (done, done without a backup, not done), the Undo's name and its two outcomes. Each takes the item's name as the outcomes call it ("the photo", or a short text's own text in quotes). No errors: plain strings.

## Invariants & assumptions

- A clause that starts with the item's name starts in lower case ("the photo was not moved"), since most of them follow a dash. The caller raises it at the start of a sentence.
- `undo` is what the strip's chip shows after "Undo: ", so it is short and has a verb.
- `ring` says "to the ring" and `move` does not: a finger moves an item to where the finger went.

## Example

```ts
const words = POSE_EDIT_WORDS.turn;
offerUndo({ target: words.undo('"Gate"') }); // Undo: turn "Gate"
```

## Tests

`authoring-settle.test.ts` reads the sentences through the composed setup: `ring` in "the undo of a Move" and "a Move into another station's circle", the others in "a finger's edit of an item".
