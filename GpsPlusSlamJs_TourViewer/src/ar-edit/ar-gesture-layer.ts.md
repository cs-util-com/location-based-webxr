# ar-gesture-layer.ts

## Purpose

The fingers on the selected item in AR. One finger anywhere moves it; two fingers turn it (twist), size it (pinch) or change its height (both the same way). The ring on the ground turns and sizes it too, the arrow beside it sets its height. What a finger lands on owns it.

The layer wires the modules of this folder to the page: `ar-gesture.ts` does the maths, `ar-pointers.ts` reads the fingers, `ar-controls.ts` draws the ring and the arrow, `ar-held-item.ts` shows the item under the finger, `ar-gesture-write.ts` writes.

## Public API

- `createArGestureLayer(host)` -> `ArGestureLayer` (both types in `../ar-gesture-host.ts`). It puts one element into `host.root`, hidden, and the styles of `ar-gesture-layer.css` into the page.
  - `follow()`: after each change of the store. Only ever takes the layer away.
  - `frame(dtS)`: once per frame of the session. Only this brings the layer up.
  - `heightAtRing(id, ringY, ringUp)`: the height for the item's pose when "Move to the ring" takes it to a ring at `ringY`, by `heightOn` (`ar-ground.ts`) over the ground the layer last found under it. Null: it is not the item at hand; it was pushed into the ground (its record keeps its depth); or the ring lies on a wall (`ringUp`, the upward part of its surface's normal, is under `AR_GROUND.leastUp`; the ring knows it without a mesh too), where the item goes to the spot itself.
  - `end()`: the session ends. What a finger holds is let go, unwritten.

## Invariants & assumptions

- **Where it is.** Over the scene while an item is selected, its sheet is closed and the item is drawn. Never for a station. The store knows (`selectCreatorFingers`): the page then draws no ring of its own.
- **It takes every touch it covers.** It cancels `beforexrselect` and picks by itself, so a tap does not select twice. It stands under the page's controls (`z-index` 4 under the panel's 5), so each button stays a button.
- **A gesture is written once, when it ends, as one step with one Undo.** Until then only the drawing moves.
- **A gesture is dropped** when the selection changes, the sheet is asked for, the session ends or the edit is refused. The item is then shown where the tour has it, and the fingers still down do nothing more. So it is when a move raises the question about the other station, but there the item stays where the finger left it: the page draws it there until the answer, and anew with it.
- After a written edit, and while that question is open, the old drawing stays where the finger left it until the page has the new one.
- What the item does not have (`arItemOf`: `turns`, `sizes`, `lifts`) has no control, no hint and no effect: a twist on an item that cannot turn leaves it still.
- The ground is looked for when the item is taken, after each edit and every half second between gestures, never while a finger is down. The half-second look of a resting item asks the mesh once per frame; a finger that comes down ends it unfinished, and an item that moved more than 5 cm meanwhile starts it again.
- **An item in the ground** (`groundM` in its record):
  - It can be pushed in as far as a tenth of its height, and 5 cm, stay over the ground; it is made no smaller than that leaves. What lies on the ground anyway (`onGround` in the placement rows) and what stands where no mesh showed the ground is not pushed in, nor does the hint offer it. A ground seen where the item stood before does not count as seen where it stands now, whether a finger moved it, "Move to the ring" or an Undo: more than 5 cm away it is only a guess until the mesh shows it there, which is asked at once.
  - **Back where it stood, what was seen there counts again**, in sight or not. Without this an item that hangs, moved to the ring, taken back by an Undo and moved again, lay on the floor: a guessed ground means that it stands. Each ground is kept with its own spot, so nothing is added to the height at each try, from a table either. What stays a guess: a spot that the mesh never showed, so a second "Move to the ring" beyond the scan puts the item onto the ring.
  - Its ground is the record's, whatever the mesh shows: touched again, it keeps its depth.
  - The mesh's height seen at its spot (`meshY`) stays known meanwhile: after an Undo of the push, a model that reaches under its pose is not taken for a raised one.
  - Moved, it goes along with the ground where the finger let go (`groundAround`), in the same step. Where the mesh does not show it, it keeps its height.
  - Its drawing is cut where the finger has it (`../ground-cut.ts`), and where the tour has it once the gesture is dropped.
- One hint at a time, each until its gesture changed an item once on this page.
- The address may set the gestures' numbers (`ar-gesture-address.ts`).
- With each gesture's end the recording gets `tourAuthoring/gestureTimed`: how fast the frames came while the item was held. Nothing of it is on the screen.
- The camera is read as the frame before left it: the session's own update comes with the drawing, after this.

## Example

```ts
const layer = createArGestureLayer(host);
store.subscribe(() => layer.follow());
registerFrameUpdate((dtS) => layer.frame(dtS));
```

## Tests

- `ar-gesture-layer.test.ts`: the real layer, maths and writer over a real tour document in jsdom, with a played page; the depth of an item in the ground: written, limited, kept.
- `../../playwright-tests/ar-finger-edit.spec.js`: on the creator's page with real touches. `ar-in-the-ground.spec.js` beside it: the look of an item in the ground.
