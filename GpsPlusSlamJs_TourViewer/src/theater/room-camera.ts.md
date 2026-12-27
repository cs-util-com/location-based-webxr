# room-camera.ts

## Purpose

The camera through which the page sees the room, taken from a frame of AR.

## Public API

- `roomCameraOf(pose) -> { eye, on } | null` - `eye` is where the camera is, `on` leads from the room onto the picture (-1 to 1 to the right and upwards), both in the phone's own coordinates. `null` while the phone does not know its place.
- It does not throw.

## Invariants & assumptions

- A phone has one view. Of a device with two, one for each eye, the first counts.

## Example

```ts
camera = roomCameraOf(context.pose) ?? camera;
```

## Tests

- `room-camera.test.ts` - against the camera of three.js.
- `ar-stage.test.ts` - what becomes of it on the stage, also while the phone is lost.
