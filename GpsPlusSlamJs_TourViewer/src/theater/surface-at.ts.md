# surface-at.ts

## Purpose

How high the surface is that is seen at a place on the picture, so that a figure is dragged over the floor and onto a table, and the camera that sees it.

## Public API

- `createSurfaceAt() -> SurfaceAt`
  - `frame(context)` - every frame of AR.
  - `camera() -> { eye, on } | null` - the camera of the last frame that had one, in the phone's own coordinates: where it is, and the way from the room onto the picture.
  - `heightAt(at | null) -> number | null` - how high the level surface is that was seen last at `at` (-1 to 1, to the right and upwards), in the phone's own coordinates; `null` before one was. Asked in every frame that needs it; `at` as `null` ends the questions and forgets the surface.
  - `isSeen() -> boolean` - whether a level surface was seen where was asked last, within the last 20 frames. A finger that moves is answered some frames late, so one frame without an answer says nothing.
- None throws.

## Invariants & assumptions

- **Only the height comes from the hit test.** An answer comes some frames late, and with the hit itself a figure would lag behind the finger and jump. Whoever asks cuts the finger's own way with that height: the figure stays under the finger, and only the height steps when the finger comes to another surface.
- The ray is asked for in the space of the phone (`viewer`). A finger that rests while the phone moves is one question. It is asked anew when the ray has turned by 0.007 radians or more, one centimetre at one and a half metres.
- Only a surface that is level to within 37 degrees counts. The front of a table does not: the figure stays on the height it had.
- While the phone does not know its place the last picture counts.

## Example

```ts
const at = createSurfaceAt();
registerXrFrameUpdate((context) => at.frame(context));
const y = at.heightAt({ x: 0, y: -0.3 }) ?? floorY;
```

## Tests

- `surface-at.test.ts` - with a camera and a made up room: that camera, a table, a phone that moves, one question for a resting finger, walls, gaps, whether a surface is seen at all, a phone that is lost or refuses.
- How well real tables and chairs are seen only a phone can show.
