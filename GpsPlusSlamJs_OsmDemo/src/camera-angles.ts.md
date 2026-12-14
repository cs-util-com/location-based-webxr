# `camera-angles.ts`

## Purpose

The camera's heading, tilt and distance as an offset from its orbit target,
and the hands-off orbit's heading over time. Pure maths shared by
`building-view.ts` (`setViewAngles`, `startOrbit`, `data-camera-angles`) and
the tests, so the link keys `cyaw`, `cpitch` and `orbit` and the drawn view
use one convention.

## Public API

- `cameraOffsetFor(yawDeg, pitchDeg, distanceM): CameraOffset` - the offset
  from the target to the camera. The scene is X east, Y up, Z south; the
  heading is where the camera LOOKS (0 north, 90 east), so the camera sits
  on the far side: `x = -sin(yaw) cos(pitch) d`, `y = sin(pitch) d`,
  `z = cos(yaw) cos(pitch) d`.
- `cameraAnglesOf(offset): CameraAngles` - the inverse: heading in
  [0, 360), tilt in degrees above the target's horizon (positive looks
  down), distance.
- `normalisedYawDeg(yawDeg)` - folds a heading into [0, 360), north as 0
  and never -0 (`url-state.ts` uses it for `cyaw`).
- `ORBIT_DEG_PER_S` (6) and `orbitYawDeg(elapsedMs, durationMs)` - how far
  the orbit has turned; 0 before it starts and from its end on.

## Invariants & assumptions

- The boot pose, offset (140, 110, 140), is heading 315 (north-west) and
  tilt 29.06 degrees.
- `cameraAnglesOf(cameraOffsetFor(y, p, d))` returns `y`, `p`, `d` for every
  heading, a tilt from 5 to 89 and a distance from 1 to 4800 m.
- The orbit ends where it began: `orbitYawDeg` is 0 at and after the end.
  `BuildingView` also copies the exact start offset back on its last frame.
- Six degrees a second: a 30 s sample sees half the compass, so a frame
  time is not one lucky heading, and each frame moves the view little.

## Examples

```ts
const offset = cameraOffsetFor(0, 45, 300); // look north, 45 degrees down
camera.position
  .copy(target)
  .add(new THREE.Vector3(offset.x, offset.y, offset.z));
```

## Tests

- `camera-angles.test.ts`: offsets for a view north and east, the boot
  pose round trip, the heading's fold (270 for a camera east of its target,
  0 never 360), and the orbit's rate, wrap, start and end.
- `camera-angles.property.test.ts`: any heading, tilt and distance the
  links accept round-trips, and the orbit's heading stays in [0, 360) for
  any time and accepted duration and is 0 from the end on.

No test data required.
