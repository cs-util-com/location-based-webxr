# ar-gesture-host.ts

## Purpose

The types through which the creator's page (`creator-setup.ts`, `creator-ar-edit.ts`) and the editing in AR (`ar-edit/`: the sheet and the fingers' edits) meet. No code.

They have a file of their own because of the bundle: `ar-edit/` imports the desktop editor's write rules (`src/editor/`), which no module that a visitor's page loads may reach. A page that takes only its types from here cannot pull them in, and `ar-edit/` can be loaded when a creator edits.

## Public API

- `SurfaceAt`: the scanned mesh under a screen point, in the gestures' coordinates. `ar-edit/ar-ground.ts` asks it.
- `ArGestureWriteHost`: what `ar-edit/ar-gesture-write.ts` needs of the page: `drawn` (a `DrawnItemInput`, `visit-drawn-pose.ts`), `refuses`, `editPose`. `CreatorSetup.gestures` is one.
- `ArSheetHost`: what `ar-edit/ar-sheet.ts` needs of the page: its session (`ctx`), the overlay to stand in (`root`), the outcome's line and its Undo (`outcome`), and calls to say an outcome (`sayWritten`: one that comes late, by the rule of the page's note), log an edit, offer its Undo, read a picture and delete an item.
- `ArSheet`: the sheet as the page drives it: `follow()` after each change of the store, and `holdsText()`, whether it keeps a text that was refused.
- `ArGestureLayerHost`: what `ar-edit/ar-gesture-layer.ts` needs of the page: all of `ArGestureWriteHost`, the outcome calls of `ArSheetHost`, the session's `camera` and odometry node (`worldGroup`), what draws an item (`rootOf`), a pick under a screen point, a selection, and the page's address.
- `ArGestureLayer`: the fingers' layer as the page drives it: `follow()`, `frame(dtS)`, `heightAtRing(id, ringY, ringUp)`, `end()`.
- (The list behind "Add" has its types in `ar-add-host.ts`.)
- `ArEditPart`: what `ar-edit/index.ts` exports, which is what `ar-edit-loader.ts` loads.

## Example

```ts
const drawn = setup.gestures.drawn(id);
const item = drawn === null ? null : arItemOf(drawn);
```

## Tests

`../tests/repo-config/tour-viewer-e2e-plan.test.js` holds that no page but the editor's reaches an editor module. What the page hands over is tested in `authoring-settle.test.ts` ("a finger's edit of an item").
