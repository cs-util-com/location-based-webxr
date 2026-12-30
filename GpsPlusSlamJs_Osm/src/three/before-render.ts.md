# `three/before-render.ts`

## Purpose

Has a scene repack its trunk-form trees and street furniture before three uploads their buffers, so the frame of a rebuild or of a camera move already draws them at their places.

## Public API

- `repackBeforeRender(scene, also?)`: sets the scene's `onBeforeRender` to `repackInstancesFor(scene, camera, also)`. It replaces a hook the scene already has. Call it once per scene; objects added later are covered.
- `repackInstancesFor(root, camera, also?)`: repacks every visible trunk-form tree mesh and street furniture mesh under `root`, each in its own frame. Returns the number of repacks (the four meshes of a tree form count once). For a consumer that needs the scene's hook for something else. `also(object, camera)` is asked for every other visible instanced mesh: a consumer's own meshes that draw what is near join the same walk, and it returns whether it repacked one.

## Invariants & assumptions

- three 0.185 renders in this order: world matrices, the scene's `onBeforeRender`, collecting the objects (which uploads the instance buffers), shadow maps, then each mesh's own `onBeforeRender`. A sort in the last one is drawn a frame late, and stays wrong on a page that draws on demand.
- No frame is asked for: the frame at hand is right, so a resting page stays at rest.
- The meshes keep their own hook, for a scene without this one: there a sort shows one frame late.
- Hidden objects are not repacked; they are when they are visible again, before they are drawn.
- Cost per frame: one walk over the visible objects, and per mesh the distance the eye has moved. The repack distances are those of `trunk-trees.ts` and `street-furniture.ts`.

## Examples

```ts
const scene = new THREE.Scene();
repackBeforeRender(scene);
scene.add(...cityObjects(city, { treeForm: "trunk" }));
renderer.render(scene, camera); // the trees are there in this frame
```

## Tests

`before-render.test.ts`, with a fake renderer that copies the buffers when three does: trees and lamps at their places in the first frame after a rebuild, the new order in the frame of a camera jump, nothing sorted or uploaded in the next frame of a still camera, the mesh's own frame under a moved parent, hidden and foreign meshes left alone.
