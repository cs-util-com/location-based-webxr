# room-around.ts

## Purpose

One `Room` (`room-mesh.ts`) for the figure that is led, of all that is known around the hand in this frame.

## Public API

- `roomAround({ mesh, belowY, hand }, belowM = 0.3) -> RoomAround` - in the coordinates of the stage. Cheap: made anew in each frame.
  - `groundAt(x, z, reachY) -> "mesh" | "hit" | "floor" | null` - of what `topAt` tells there.
- Throws only when the mesh does.

## Invariants & assumptions

- **At each place the mesh counts first, then the surface below the hand, then the floor at 0.**
- Where the mesh has something up to 0.8 m over the hand, nothing else counts there, also when all of it is out of reach. Else there would be a floor within a chair, and a figure around which the mesh of a chair appears would not be let out on its top.
- The surface below the hand is flat and reaches 0.3 m around it, for the figure follows the hand a bit behind. On a made table it sank at 0.05 m with a hand of 2 m a second; from 0.1 to 1 m nothing changed.
- A surface that is seen over the hand is a table that the figure is led under, and does not count.
- Only the mesh has walls and ceilings. Without one, a figure climbs what the hand is above.

## Example

```ts
const room = roomAround({ mesh: null, belowY: 0.45, hand: [0, 0.6, 0] });
room.topAt(0, 0, 0.6); // 0.45
```

## Tests

`room-around.test.ts`, and with the walk `figure-lead.test.ts`.
