# window-layer.ts

## Purpose

Draws the windows of a city: one instanced draw for each part of it, two
triangles for each grid of windows, and only the grids near the camera.

## Public API

- `windowObjects(windows) -> Mesh[]` - one mesh, or none for a city without
  windows. It frees its geometry when it leaves its parent; the material is
  shared (`userData.sharedResources`).
- `repackWindowsForCamera(mesh, camera) -> boolean` - chooses the grids to draw
  once the camera has moved 20 m. False when nothing was done, and for any other
  object. [`before-render.ts`](before-render.ts.md) calls it for a whole scene.
- `setWindowsSunHeight(sunUp)` - lights the windows of every city for the y of
  the unit vector towards the sun: none by day, all evening lights below -0.1.
- `WINDOW_REACH_M`, `WINDOW_MAX_GRIDS` - where windows end, and the limit of
  grids for each mesh (two triangles each).

## Invariants & assumptions

- **The nearest blocks win** when the limit cuts.
- Over the last part of the reach the windows fade into the wall, so their end
  is not a line.
- `position` is empty on purpose: a pass with its own material (depth, ambient
  occlusion) draws nothing and sees the wall.
- The grids lie 3 cm in front of their walls and write no depth.
- A ray never hits them: a click is the wall's.

## Examples

```ts
const city = buildCity(features, { ...options, extras: ["windows"] });
scene.add(...windowObjects(city.windows));
setWindowsSunHeight(towardsSun.y);
```

## Tests

`window-layer.test.ts`: no object without windows, the limit, nothing hit, the
shared material, nearest first within reach, places in metres, no work for a
small step, no light by day. `before-render.test.ts`: in place in the first frame.
