# A sort before render reaches the GPU a frame late - followup

Status: solved for a scene that calls `repackBeforeRender`
(`three/before-render.ts`), which OsmDemo's map does. Open for AR: the
framework owns that scene, so a sort there still shows one frame late, and
the next frame corrects it. Filed 2026-12-15.

`trunk-trees.ts` and `street-furniture.ts` re-sort their instances in
`onBeforeRender`. three 0.185.1 uploads a mesh's instance buffers when it
collects the objects to draw (`projectObject` calls `objects.update`), which
is before that hook runs. Read from the renderer's source, not yet seen on
a screen.

## Effect

- In the frame of a sort the new `count` is drawn with the previous order
  still on the GPU. A tree or lamp can miss, or show at another one's place
  or level, for that one frame; the next frame corrects it.
- It happens on every sort: after a 2 m camera move for the trees, and when a
  sight limit (`instance-sight.ts`) is set or lifted.
- The default crown-only trees are not affected, and neither is the sight
  limit on any other mesh: it packs before the render starts.

## What to do

- Sort before the render: export one call that takes the objects and the
  camera, as `limitInstanceSight` does, and have each consumer call it in its
  frame, or keep the previous `count` until the buffers are uploaded.
- Test with a fake renderer that copies the buffers when three would, and
  compares what is drawn in the frame of the sort.
