# heading-up-rotation.ts

## Purpose

Compute the three.js `CSS3DObject` quaternion that yaws the flat live minimap
in its own plane so its north edge points along a given scene azimuth, instead
of the fixed north-up baseline. Heading-up mode passes true north of the scene
root; the map is world-locked and seen through the live camera, so the bearing
the user faces lies straight ahead on screen. See the
heading-up plan.

## Public API

- `headingUpQuat(azimuthDeg: number): [x, y, z, w]`
  - Input: the in-plane yaw to apply, in degrees, in the atan2(x,−z) azimuth
    convention (0° = the map's north edge points along world −Z; +90° = +X).
    **The live overlay passes the scene azimuth of true north at the scene
    root (90), NOT the user heading** (see the camera-relative note below). Any range is accepted (`deg` ≡ `deg+360`).
  - Output: a unit quaternion `yaw(−azimuthDeg about +Y) · tilt(−π/2 about +X)`.
  - `azimuthDeg = 0` returns the baseline tilt-only orientation (north-up).
  - No error modes — pure numeric function, no allocation per call beyond the
    returned tuple (uses module-scoped scratch quaternions).

## Invariants & assumptions

- The minimap's baseline orientation is exactly `rotation.x = −π/2`
  (`leaflet-map-overlay.ts`), so the DOM-plane normal (local +Z) maps to world
  +Y. `headingUpQuat` preserves this: the yaw is about +Y, so the normal is
  invariant — the map stays flat and only spins in-plane.
- The map's parent (`CameraFollower`) is rotation-identity, so object-local axes
  equal world axes; the yaw is about true world up.
- **Camera-relative:** the minimap is world-locked but is composited through the
  **live head-tracked camera** (`css3dManager.render(scene, camera)`), so the
  camera already rotates the map's on-screen appearance as the user turns. The
  scene root, where the map's follower sits, is the GPS-world NUE frame
  (X = North, Z = East). The camera sits under `arWorldGroup` (the alignment)
  and the WebXR basis change, so its world pose already includes the
  alignment. True north at the scene root is therefore +X, azimuth 90,
  constant. A camera with true heading `h` has scene azimuth `h + 90` and sees
  bearing `h` ahead on a map yawed to 90, with no lag. The user heading is
  never the yaw: it is the heading at the last GPS fix and would count the
  camera's turn twice.
- **Sign:** axis + magnitude are test-pinned; the _perceived_ turn direction was
  **device-verified correct with `YAW_SIGN = -1`** (2026-06-29). `YAW_SIGN`
  remains the single knob to flip if a future frame/convention change inverts it.

## Examples

```ts
import { headingUpQuat } from './heading-up-rotation';
// Heading-up: the map's north edge at true north of the scene root (+X).
cssObject.quaternion.set(...headingUpQuat(90));
```

## Tests

- `heading-up-rotation.test.ts`:
  - `headingUpQuat`: baseline tilt at 0; unit-quaternion; plane normal stays +Y
    for all inputs (in-plane spin only); north edge maps −Z at 0° / +X at 90°;
    properties (north edge horizontal + unit; `deg` ≡ `deg+360`).
