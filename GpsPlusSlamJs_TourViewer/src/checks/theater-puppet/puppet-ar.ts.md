# puppet-ar.ts

## Purpose

AR for the puppet page: the phone's pose in each frame and the room's mesh from its depth, both in the phone's own coordinates.

## Public API

- `openPuppetAr(overlay, content, handlers) -> Promise<void>` - from within a tap. Rejects when the browser or the person refuses, and leaves nothing behind.
  - `onFrame(timeS, dt, phone)`, `onRoom(triangles)`, `onReset()`, `onNoDepth()`, `onEnded()`.

## Invariants & assumptions

- The framework's `createEnvironmentMesh`, fed from the depth at `MESH_DEPTH`: 4 m around the phone, built anew at most twice a second in a worker. `mesh-surface.ts` itself only answers rays of the camera, and the figure asks straight down.
- `onReset` comes when the phone finds its place anew; the mesh is emptied before.
- Without depth there is no mesh, and the figure only hangs from the hand.

## Tests

None of its own: a phone, or a browser with a WebXR in its place, has to run it.
