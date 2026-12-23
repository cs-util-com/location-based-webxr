# `walk.ts`

**Purpose:** the invented recording: a phone carried through the room.

## Public API

- `phoneAt(u): Pose` for 0 to 1 of the walk; other values are clamped.
- `phoneRay(pose, a, b)`: direction through a point of its picture, -1 to 1.
- `depthPicture(pose, w, h, out)`: distances in metres, `Infinity` for none.
- `depthColor(metres)`: red, green and blue, 0 to 255.
- `recordWalk(cell, pause): Promise<Recording>`: all cubes with the moment each
  was first seen. `pause` is awaited between slices.
- `knownAt(recording, u)`: how many cubes were known by then.

## Invariants & assumptions

- The recording is the same every time.
- `order` is sorted by the moment, so the first `knownAt(…)` of it are shown.

## Example

```ts
const recording = await recordWalk(0.16, pause);
view.showFirst(knownAt(recording, 0.5));
```

## Tests

`walk.test.ts`, `walk.property.test.ts`.
