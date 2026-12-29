# room-depth.ts

## Purpose

The mesh of the room from the phone's depth, in the phone's own coordinates, for whoever leads a small figure: the theater (`ar-stage.ts`) and the puppet page (`src/checks/theater-puppet/`).

## Public API

- `createRoomDepth() -> RoomDepth`
  - `onCaptured(sample)` - the callback `depth.onCaptured` of `initAR`. The session has to ask for depth as it starts.
  - `read(isRead)` - while AR runs: starts to read depth and to build, or stops. Asking for the same again changes nothing. Throws when the mesh cannot be made.
  - `triangles() -> Triangles | null` - what is built by now, the same object until there is more.
  - `moved(back | null)` - the phone's coordinates became others; `back` leads from the old ones to them.
  - `release()` - lets go of the mesh and its worker.
- `movedTriangles(triangles, matrix)` - where a matrix puts them.

## Invariants & assumptions

- The framework's `createEnvironmentMesh`, fed at `MESH_DEPTH` (24 x 24 points, 5 times a second): 4 m around the phone, built anew at most twice a second, in a worker.
- Nothing is made before the first `read(true)`. After `read(false)` the mesh stays and costs only memory: whoever tries again has the room at once.
- **When the coordinates move, what is built moves along.** The grid of the framework cannot be turned, so it begins anew, and the triangles of before stay beside those that come: a place that was seen on both sides of it has two surfaces, off by what the phone was wrong. Without a `back` all of it is dropped.

## Example

```ts
const depth = createRoomDepth();
await initAR(
  overlay,
  { enableDepthSensingFeature: true },
  {},
  {
    depth: { onCaptured: depth.onCaptured },
  },
);
depth.read(true);
```

## Tests

- `room-depth.test.ts` - with the framework's own grid and mesher on made samples: when it is built, coordinates that move with and without a word by how much.
- A real room only a phone can show.
