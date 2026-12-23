# ar-gesture-host.ts

## Purpose

The types through which the creator's page (`creator-setup.ts`) and the fingers' edits in AR (`ar-edit/`) meet. No code.

They have a file of their own because of the bundle: `ar-edit/` imports the desktop editor's write rules (`src/editor/`), which no module that a visitor's page loads may reach. A page that takes only its types from here cannot pull them in, and `ar-edit/` can be loaded when a creator edits.

## Public API

- `DrawnItemInput`: an item of the tour with all that says where it is drawn: the visit with its alignment and zero, its AR placement, and the code's frame it hangs in. `ar-edit/ar-item.ts` makes the item the gestures see from it.
- `SurfaceAt`: the scanned mesh under a screen point, in the gestures' coordinates. `ar-edit/ar-ground.ts` asks it.
- `ArGestureWriteHost`: what `ar-edit/ar-gesture-write.ts` needs of the page: `drawn`, `refuses`, `editPose`. `CreatorSetup.gestures` is one.

## Example

```ts
const drawn = setup.gestures.drawn(id);
const item = drawn === null ? null : arItemOf(drawn);
```

## Tests

`../tests/repo-config/tour-viewer-e2e-plan.test.js` holds that no page but the editor's reaches an editor module. What the page hands over is tested in `authoring-settle.test.ts` ("a finger's edit of an item").
