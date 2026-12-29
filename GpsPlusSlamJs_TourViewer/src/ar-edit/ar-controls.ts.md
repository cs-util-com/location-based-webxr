# ar-controls.ts

## Purpose

The controls of a selected item in AR, drawn: the editor's ring on the ground with its knob and dots, and the height handle beside the item; and the place where its name or a value stands. One object for every page that uses the gestures.

## Public API

- `createArControls(parent, pictures) -> ArControls` - draws into `parent`, whose axes are those of the views.
  - `layOut(view, item | null)` - where the controls are now, after each event and in each frame. `item`: the stored pose, the shown one, the value that changes, its outline, the height of the ground.
  - `targetAt(view, at, itemAt) -> TouchTarget` - what a finger comes down on, for `ar-gesture.ts`.
  - `draw(view)` - puts what was laid out into the scene, once per frame.
  - `from() -> ArItemPose | null` - the pose at which the value began to change.
  - `labelAt(view) -> ScreenPoint | null` - over the item, and always on the screen; `null` while nothing of it is ahead.
  - `spots(view)` - the knob, one dot and the handle on the screen, for a browser test.
  - `dispose()`.
- `drawControlPictures() -> ControlPictures` - paints the pictures. Needs a 2D canvas, throws without one.

## Invariants and assumptions

- An item may have no knob (`turns: false`), no dots (`sizes: false`) or no height handle (`lifts: false`); without a word it has all of them.
- The ring lies on the ground at `groundY`, also under an item in the air, and around one that stands in the ground. An item's height (`liftM`) is its lower edge's.
- The ring's parts lie within 1.5 cm of the floor (`LIFTS`): from eye height the 3D view's heights draw the knob off its ring.
- In the scene the parts are called `ring`, `knob`, `dot` (the first one) and `handle`, for whoever looks at a page from outside.
- A ring and a handle that are held go with the value from where they were when it began to change. The handle keeps the side it stood on last.
- While a value changes, only its part is shown. The line from an item in the air to the ground always stays.
- An item whose spot is behind the viewer has no ring and no handle; its name stands over what is seen of it.

## Example

```ts
const controls = createArControls(world, drawControlPictures());
controls.layOut(view, { stored, shown, changing, shape, groundY: 0 });
controls.draw(view);
```

## Tests

- `ar-controls.test.ts` - the ring under an item in the air, the parts while a value changes, the label of an item that reaches out of the screen or behind the viewer.
- `gesture-stage.test.ts`, `ar-parts.test.ts`, and the browser specs of the pages that use it.
