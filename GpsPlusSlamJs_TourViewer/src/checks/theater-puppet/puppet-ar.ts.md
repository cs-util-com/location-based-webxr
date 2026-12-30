# puppet-ar.ts

## Purpose

AR for the puppet page: the phone's pose in each frame and the room's mesh from its depth, both in the phone's own coordinates.

## Public API

- `openPuppetAr(overlay, content, handlers) -> Promise<void>` - from within a tap. Rejects when the browser or the person refuses, and leaves nothing behind.
  - `onFrame(timeS, dt, phone)`, `onRoom(triangles)`, `onReset()`, `onNoDepth()`, `onEnded()`.

## Invariants & assumptions

- The mesh is that of `src/theater/room-depth.ts`, read from the start of AR to its end. `mesh-surface.ts` of the framework only answers rays of the camera, and the figure asks straight down.
- `onReset` comes when the phone finds its place anew; the mesh is emptied before.
- Without depth there is no mesh, and the figure only hangs from the hand.

## Tests

None of its own: a phone, or a browser with a WebXR in its place, has to run it.
