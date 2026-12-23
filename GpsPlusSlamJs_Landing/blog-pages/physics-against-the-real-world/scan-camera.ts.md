# `scan-camera.ts`

**Purpose:** how the first scene looks at the room and reads it.

## Public API

- `frameScan(view, w, h)`: points the camera for a stage of that size.
- `visibleCubes(view, grid)`: the cubes that can be seen from there, the 100 %
  of the counter.
- `knownShare(visible, grid)`: how much of these cubes is known, in percent; 0
  when there are none.
- `readAround(view, grid, random, reading, area)`: random readings around a
  point; returns the cubes that have just become known.

## Invariants & assumptions

- A cube is known after two readings.
- It runs without a browser, so that the test sweeps with the page's own code.

## Example

```ts
frameScan(view, 362, 481);
readAround(
  view,
  grid,
  random,
  { u: 0.5, v: 0.5, rays: 260 },
  { w: 0.4, h: 0.4 },
);
```

## Tests

`scan-camera.test.ts`: sideways strokes reach every piece of furniture, and the
share is right after the phone was turned.
