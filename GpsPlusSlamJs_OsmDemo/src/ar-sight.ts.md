# `ar-sight.ts`

## Purpose

What AR leaves out of the city: the instances too far from the user to be seen. The city handed to a session is the whole held one, the user's cell and its neighbours, while the AR camera ends at `AR_CAMERA_FAR_M` (1000 m) in full fog.

## Public API

- `limitToArSight(objects, eye)`: limits every instanced mesh among `objects` to the far plane plus the margin around `eye` (the objects' own frame, metres: the city's objects have no transform of their own, so it is their parent's frame). Called every frame by `BuildingView.followArUser`; it repacks only when the user has moved 10 m (`limitInstanceSight` of `osm-h3/three`).
- `liftArSight(objects)`: gives them all their instances back.

## Invariants & assumptions

- **Merged meshes need nothing.** Buildings, roads and areas are merged in chunks, and three drops a chunk whose bounding sphere lies past the far plane. An instanced mesh (trees, markers) is one draw over the whole city, which that test cannot cut.
- Instances are kept `AR_SIGHT_MARGIN_M` (100, private to the module) past the far plane. The margin covers an instance's own reach (up to about 20 m from its origin), the 10 m repack step, and the far plane being a plane: off the view's middle it lies further from the user than straight ahead. An instance comes in at 1090 m or more, which is behind the far plane up to 23 degrees off the middle and in at least 85 % fog up to 33 degrees.
- The street furniture is left out: it packs its own 80 m cut and is hidden in AR. The forests are not among the objects; they are paused in AR.
- Objects a rebuild brings are limited on the next frame, before they are drawn. A city that gains one cell's objects keeps the packing of the others.
- Objects a rebuild takes out of the city are disposed. One that should be used again must first get its instances back (`liftInstanceSight` of `osm-h3/three`): `liftArSight` reaches only the objects still in the city.
- Nothing here runs outside AR: the picture, the draw calls and the buffers are then as built.

## Examples

```ts
limitToArSight(group.children, group.worldToLocal(cameraWorld.clone()));
// on leaving AR:
liftArSight(group.children);
```

## Tests

`building-view-ar-hold.test.ts` ("AR submits what is within sight"): nothing beyond is submitted, a neighbour cell's content within sight is, walking brings more in, leaving AR restores everything. `ar-mode.test.ts`: the view is told where the user stands on every frame, and a failed start restores.
