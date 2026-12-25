# surface-at.ts

## Purpose

Where a finger on the picture points to in the room, so that a figure is dragged over the floor and onto a table, also while the phone moves.

## Public API

- `createSurfaceAt() -> SurfaceAt`
  - `frame(context)` - every frame of AR.
  - `camera() -> { eye, on } | null` - the camera of the last frame that had one, in the phone's own coordinates: where it is, and the way from the room onto the picture.
  - `toScreen(point) -> OnScreen | null` - where a point of the phone's own coordinates is on the picture. `null` behind the phone, and before it knew its place.
  - `placeAt(at | null, elseY) -> Vector3 | null` - the place on the surface that is seen at `at`, or at the height `elseY` until one was seen. `null` above the horizon and further away than 6 m. Asked in every frame that needs it; `null` instead of a place ends the questions and forgets the surface.
  - `isSeen() -> boolean` - whether a level surface was seen where was asked last, within the last 20 frames. A finger that moves is answered some frames late, so one frame without an answer says nothing.
- `OnScreen` - `{ x, y }`, -1 to 1, to the right and upwards.
- None throws.

## Invariants & assumptions

- **Only the height comes from the hit test; the place is the finger's ray cut with that height.** An answer comes some frames late, and with the hit itself the figure would lag behind the finger and jump. So it stays under the finger in every frame, and only the height steps when the finger comes to another surface.
- The ray is asked for in the space of the phone (`viewer`). A finger that rests while the phone moves is one question. It is asked anew when the ray has turned by 0.007 radians or more, one centimetre at one and a half metres.
- Only a surface that is level to within 37 degrees counts. The front of a table does not: the figure stays on the height it had.
- While the phone does not know its place the last picture counts.

## Example

```ts
const at = createSurfaceAt();
registerXrFrameUpdate((context) => at.frame(context));
const place = at.placeAt({ x: 0, y: -0.3 }, floorY);
```

## Tests

- `surface-at.test.ts` - with a camera and a made up room: that camera, the way to the picture and back, a table, a phone that moves, one question for a resting finger, walls, gaps, the horizon, the reach, whether a surface is seen at all, a phone that is lost or refuses.
- How well real tables and chairs are seen only a phone can show.
