# gesture-stage.ts

## Purpose

The scene of `ar-gestures.html`: the items, the ring, the height handle, the gestures and the value over the item. AR and the desk view use the same stage with a camera each.

## Public API

- `createGestureStage({ store, params, root, showLabel })` -> `scene`, `place(at, yaw)`, `frame(camera)`, `letGo()`, `spots()`, `dispose()`.
- `StageLabel`: the value's text and place on the screen.

## Invariants & assumptions

- Everything is computed on the floor's own axes (the `world` group), so the gestures do not know where AR put its origin.
- `frame` runs before the page renders: it reads the gathered moves with this frame's camera, so a ring held while the phone moves stays under the finger.
- The pose while a value changes is held here, not in the store; the end of the gesture is one action.
- The ring's parts lie within 1.5 cm of the floor (`LIFTS`): from eye height the 3D view's heights draw the knob off its ring.
- While a value changes, only its part is shown, and the label with that one value. The line from an item in the air to the ground always stays. A move shows the distance from the viewer, a turn the degrees since the finger landed.
- `spots()` is for the browser test only.

## Tests

- `gesture-stage.test.ts`: the line to the ground during each gesture, `letGo` in the middle of one, `dispose`. What is painted on a 2D canvas is stubbed.
- `playwright-tests/ar-gestures.spec.js`, with real touches on the desk view.
