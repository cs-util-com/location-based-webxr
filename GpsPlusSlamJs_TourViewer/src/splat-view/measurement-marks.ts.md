# measurement-marks.ts

## Purpose

Draws measured lines over a splat: each with a dark edge, a dot at each point,
and the length beside it; for an area its size in the middle.

## Public API

- `createMeasurementMarks() -> MeasurementMarks`
  - `group` - to be added to the scene, in the frame of the splats.
  - `set(number, measurements)` - the marks of a stretch, in the place of those it
    had; an empty list removes them. They are hidden until `show` names them.
  - `show(numbers)` - shows the marks of these stretches and hides all others.
  - `fit(perPixel)` - how large a CSS pixel is 1 m ahead of the camera, metres; to
    be called when the picture or its angle changes. Also holds for later marks.
  - `dispose()` - frees all of it.

## Invariants & assumptions

- **Nothing hides a line.** There is no depth test, and the marks are drawn
  after the splats (`renderOrder` 2 to 5 over their 0).
- The colours and sizes are the Recorder's. The dark edge (1.5 px on each side)
  makes an orange line visible on a pale wall.
- Lines, dots and labels keep their size on the screen at any distance. The
  lines' width is in CSS pixels: three's `LineSegments2` takes the size of the
  picture from the renderer at every frame.
- Labels are not moved apart: two lengths close together can overlap.
- The materials are shared by all marks; a label's texture is its own and is freed with
  it.

## Example

```ts
const marks = createMeasurementMarks();
scene.add(marks.group);
marks.set(1, stretch.measurements ?? []);
marks.fit((2 * Math.tan(fov / 2)) / heightPx);
marks.show([1]);
```

## Tests

`measurement-marks.test.ts` (jsdom, without pixels): edge, order, text, size,
what is shown and what is freed. In a real picture, a line behind a wall among
them: `playwright-tests/splat-open-saved.spec.js`.
