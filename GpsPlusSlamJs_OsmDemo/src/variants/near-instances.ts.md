# `near-instances.ts`

**Purpose:** keeps an instanced mesh to what is near the camera.

**Public API**

- `drawNearOnly(mesh, everyM, pack)`: `pack(eye)` writes the near instances to
  the front of the mesh's buffers, marks them for upload and gives their number.
- `repackNearInstances(object, camera)`: calls `pack` before the first draw and
  whenever the camera has moved `everyM` metres. False for any other object.

**Invariants**

- `building-view.ts` hands `repackNearInstances` to the scene's hook
  (`repackBeforeRender` of the Osm package), which runs before three uploads
  the buffers: the frame at hand is right and no further one is asked for, so a
  page at rest stays at rest.
- `pack` must not set `mesh.count` itself.

**Tests:** `near-instances.test.ts`.
