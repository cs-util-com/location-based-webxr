# ar-gesture.ts

## Purpose

The gestures on a selected item in AR as a pure state machine: finger events in, the pose to show and at most one edit per gesture out.

## Public API

- `gestureStep(state, event, scene, params)` -> `GestureStep`:
  - `pose`: what to show while a gesture holds the item; null: the stored pose.
  - `changing`: the value that changes (`move`, `turn`, `size`, `lift`), for the label.
  - `edit`: to store, or null. Store it before the next event.
  - `tap`: a tap and the item it is on (null: empty ground).
  - `groundY`: the height of the ground under an item that is moved, also with the edit that ends the move; null where the scene does not tell it.
  - `isOut`: the finger that moves the item points over the horizon or too far away, so the item waits at the last good place.
- `NO_GESTURE`, `NO_STEP`: the state and the step to begin with.
- `scene`: the view, the height of the ground, the selected item with the bounds of its size, and two things only some scenes have:
  - `groundAt(at)`: how high the ground is that is seen at a place of the screen, null where that is not known. It is asked where the item's spot is about to be drawn, during a move only.
  - `pushesUnseen`: an item whose spot is not on the screen is pushed.
- `editedPose(pose, edit)`: the pose with an edit applied, for the store.
- `DEFAULT_GESTURE_PARAMS`: every threshold by name. How they were chosen: `two-finger-lock.ts.md`.

## Rules

- A touch is given when the finger lands: to the height handle, the knob or a dot, else to the selected item. The ring's middle counts as the item.
- **One finger** moves the item's spot on the ground by as many px as the finger went, wherever it is on the screen. Over the horizon and beyond 30 m the last good place stays, and the item moves on only once the finger is back where it left it. The first 12 px tell a drag from a tap and are not part of the value; this holds for the parts too.
- **Where the ground is not level** (`groundAt`), the item lands on whatever is seen where its spot is drawn: as the height changes from the floor to a table the item stays at the same place of the screen. An answer may come late: a `move` with the finger where it was puts the item on it.
- **An item that is not seen** does nothing, or follows by millimetres, for its spot is behind the viewer or far below the screen. With `pushesUnseen` it goes away from the viewer as the finger goes up, and to the side with it, and follows the finger like any other once its spot is on the screen. Two fingers lift it.
- **Two fingers** settle on one meaning, whose value starts at zero there. A shift lifts the item, moves it, or (`pan: none`) does nothing, and then nothing else happens either.
- **A second finger within 200 ms** takes a move back and makes it one two-finger gesture. Later, the move is written as its own edit first.
- **A part** keeps to its finger, and later fingers do nothing. Two fingers put down together are one wish though, also where one of them met a part: a held part that has not moved yet lets go, and a second finger that lands on a part joins. In a simulation 6 % (2.5 m away) to 11 % (10 m away) of all pinches begin with the first finger on a dot or the knob, and as many with the second.
- When one of two fingers lifts, the edit is written and the other does nothing until all are up.
- A third finger, a finger the browser takes away, or `reset` (AR ended, the item was let go) gives the stored pose back and writes nothing.

## Invariants and assumptions

- A `move` event carries every finger that moved in the frame. Told one by one, two fingers in parallel look like a pinch.
- The view is read at each event: what is held is moved from where it is drawn now, so a phone that moves under a resting finger changes nothing.
- A lift forgets the way its finger went to the side. Else that way would become height as soon as the phone rolls.
- Changes below 0.1 mm or 0.01 degrees are no edit.
- The knob gives whole degrees and a dot three digits, as in the 3D editor; pinch and twist are not rounded.

## Example

```ts
const step = gestureStep(state, event, { view, groundY, selected });
if (step.edit) store.dispatch(edited(step.edit));
draw(step.pose ?? storedPose);
```

## Tests

- `ar-gesture.test.ts`: one example per rule, a table under the finger, items behind and under the viewer.
- `ar-gesture.property.test.ts`: any sequence of up to four fingers writes one edit per gesture at most and exactly what was shown, none after a cancel; side effects of shift and pinch; no jump for small steps.
- `ar-gesture.sweep.test.ts`: the thresholds over simulated fingers.
