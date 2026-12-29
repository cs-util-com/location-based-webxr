# ar-gesture-write.ts

## Purpose

The one way from a gesture's edit into the tour. `ar-gesture.ts` says where a finger let go, in the numbers it worked on; this file says what the tour is told. The other way, from the tour to the gestures, is `ar-item.ts`.

## Public API

- `createArGestureWriter({ host, commands })` -> `(id, edit, ground) => ArGestureWritten`. `ground` (`GestureGround`) is the one the gesture ran on: its height, the item's lower edge over its foot, the item's drawn scale, and for a moved item that stands in it how much higher it is there (`risesM`).
  - `written`: the tour has it, as one step with one Undo.
  - `asking`: a move into another station's circle. Nothing is written until the creator answered in the object list; the item is shown at its new place meanwhile.
  - `refused`: nothing was written, the page said why, and the item stands where it stood.
  - `unchanged`: nothing was written and nothing is said. The finger changed nothing, or something the item does not have.
- `host` is an `ArGestureWriteHost` (`../ar-gesture-host.ts`): what it needs of the creator's page. `CreatorSetup.gestures` is one.

## Invariants and assumptions

- **A pose goes through `editPose`** (`object-editing.ts`, which calls `writeArPose`), **a size through the AR edit commands' `scene`** (`groundStays`: the pinch keeps enough of the item over the ground itself). Nothing is written here.
- **A turn is told as a difference to the heading the item is drawn at**, the shorter way round, and a lift as a difference to the drawn height. A move keeps the height the item is drawn at. So a rounding of the drawn pose never becomes a change of what the finger did not touch.
- **A lift below the ground writes where the ground meets the item** (`groundM`), one to the ground or over it takes that away. A move or a turn keeps it.
- The item is read when the edit is written, not when the finger landed. An alignment that changed in between moves an item that stands at its geo in odometry, and the target the finger chose stays where it was.
- **An edit that is none is dropped before anything is asked**, so a tap that turned nothing is not refused by a running Finish.
- An item that is gone is refused in words. One that has nothing to hold (`arItemOf` gives null) is `unchanged`.
- A moved item that faces by its compass keeps its compass heading, though it may then turn against the room (`ar-pose-write.ts` says why). The drawn turn follows the settle's choice of now, by the angle between that and what the item was drawn through.

## Example

```ts
const write = createArGestureWriter({ host: setup.gestures, commands });
if (step.edit !== null) write(selectedId, step.edit, { groundY, edgeM: 0 });
```

## Tests

- `ar-gesture-write.property.test.ts`: over every kind and view, with and without a stored code, any alignments, items 0.5 to 50 m away: an edit written and read back is the pose the finger left; the visit's end puts the item where its alignment puts that pose; nothing is written for a part the item does not have, nor for what it already is; a size that the commands refuse is told as refused; the ground of an item pushed into it, through a move, a turn and the visit's end.
- `../authoring-settle.test.ts` "a finger's edit of an item": the same through the composed page, with the Undo, the words, the log and the refusals.
