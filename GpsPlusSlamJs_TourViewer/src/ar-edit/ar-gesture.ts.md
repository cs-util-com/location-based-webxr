# ar-gesture.ts

## Purpose

The gestures on a selected item in AR as a pure state machine: finger events in, the pose to show and at most one edit per gesture out.

## Public API

- `gestureStep(state, event, scene, params)` -> `GestureStep`:
  - `pose`: what to show while a gesture holds the item; null: the stored pose.
  - `changing`: the value that changes (`move`, `turn`, `size`, `lift`), for the label.
  - `edit`: to store, or null. Store it before the next event.
  - `tap`: a tap and the item it is on (null: empty ground).
  - `isOut`: the finger that moves the item points over the horizon or too far away, so the item waits at the last good place.
- `NO_STEP`: the step to begin with, and in it the state.
- `scene`: the view, the height of the ground, the selected item with the bounds of its size and, for one that can be pushed into the ground, how low it goes (`minLiftM`), and one thing only some scenes have:
  - `pushesUnseen`: an item whose spot is not on the screen, or is seen too flat, is pushed.
- `editedPose(pose, edit)`: the pose with an edit applied, for the store.
- `changesPose(pose, edit)`: whether an edit changes the pose by more than rounding, the rule the machine itself writes by.
- `DEFAULT_GESTURE_PARAMS`: every threshold by name. How they were chosen: `two-finger-lock.ts.md`.

## Rules

- A touch is given when the finger lands: to the height handle, the knob or a dot, else to the selected item. The ring's middle counts as the item.
- **One finger** moves the item's spot on the ground by as many px as the finger went, wherever it is on the screen. Over the horizon and beyond 30 m the last good place stays, and the item moves on only once the finger is back where it left it. The first 12 px tell a drag from a tap and are not part of the value; this holds for the parts too.
- **An item goes up to `maxLiftM` and down to `minLiftM`** from `groundY`. The default has nothing below the ground; a scene whose items may stand anywhere gives a value below 0.
- **An item that can be pushed into the ground** (`selected.minLiftM` below 0) goes down to that value, and rests on the ground first: for `catchPx` of the finger's way it stays at height 0, down and up alike, for the two fingers and for the handle. Where the item stands follows from where the finger is, not from how it came there. One that starts on the ground rises at once.
- **An item that is not seen** does nothing, or follows by millimetres, for its spot is behind the viewer or far below the screen. With `pushesUnseen` it goes away from the viewer as the finger goes up, and to the side with it, and follows the finger like any other once its spot is on the screen. Two fingers lift it.
- **A plane that is seen flat** is treated alike with `pushesUnseen`: where the eye is less than a fifth of the distance above or below the item's level (about 12 degrees), a pixel would be metres. There the item goes by as much as a pixel covers on a wall at its distance: away as the finger goes up, or nearer where its level is above the eye, for there what is nearer is drawn higher. A push that would lead beyond 30 m leaves it where it is.
- **Two fingers** settle on one meaning, whose value starts at zero there. A shift lifts the item, moves it, or (`pan: none`) does nothing, and then nothing else happens either.
- **A second finger within 200 ms** takes a move back and makes it one two-finger gesture. Later, the move is written as its own edit first.
- **A part** keeps to its finger, and later fingers do nothing. Two fingers put down together are one wish though, also where one of them met a part: a held part that has not moved yet lets go, and a second finger that lands on a part joins. In a simulation 6 % (2.5 m away) to 11 % (10 m away) of all pinches begin with the first finger on a dot or the knob, and as many with the second.
- When one of two fingers lifts, the edit is written and the other does nothing until all are up.
- A third finger, a finger the browser takes away, or `reset` (AR ended, the item was let go) gives the stored pose back and writes nothing.

## Invariants and assumptions

- A `move` event carries every finger that moved in the frame. Told one by one, two fingers in parallel look like a pinch.
- The view is read at each event: what is held is moved from where it is drawn now, so a phone that moves under a resting finger changes nothing.
- A lift forgets the way its finger went to the side. Else that way would become height as soon as the phone rolls.
- Changes below 0.1 mm or 0.01 degrees are no edit. A turn all the way round is none either.
- The knob gives whole degrees and a dot three digits, as in the 3D editor; pinch and twist are not rounded.

## The catch: 64 px

It tells an item let down onto the ground from one that is meant to go into it. No phone was at hand, so simulated fingers say how many of those that meant the ground go past it (`ar-gesture.sweep.test.ts`: 20 000 fingers at 40 to 350 px/s, told of the stop after 150 to 350 ms):

- 84 % at 16 px, 65 % at 24, 52 % at 32, 33 % at 48, **20 % at 64**, 5 % at 96.
- 64 px are 21 cm of height at 2.5 m, which a finger that means it has to go on top. At 96 px it is a third of a metre, and an item 4 m away would need more than half the screen for its first 30 cm.
- All of it rests on the assumed speeds. Slow hands (under 150 px/s) are caught by 48 px as well; if an item let down in the field ends up in the ground more often than one time in five, 96 is the next value to try. The words and the faint part show it at once, and one Undo takes it back.

## Example

```ts
const step = gestureStep(state, event, { view, groundY, selected });
if (step.edit) store.dispatch(edited(step.edit));
draw(step.pose ?? storedPose);
```

## Tests

- `ar-gesture.test.ts`: one example per rule, a table under the finger, items behind and under the viewer, the catch at the ground.
- `ar-gesture.property.test.ts`: any sequence of up to four fingers writes one edit per gesture at most and exactly what was shown, none after a cancel; side effects of shift and pinch; no jump for small steps; at the ground an item stands by where the finger is, whatever way it took.
- `ar-gesture.sweep.test.ts`: the thresholds over simulated fingers.
