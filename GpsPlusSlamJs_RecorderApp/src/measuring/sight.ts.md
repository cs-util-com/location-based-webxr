# `measuring/sight.ts`

## Purpose

Turns the camera of an XR frame into the ray through the crosshair, and places in the room into places on the screen.

## Public API

- `sightOf(view): Sight`: from an `XRView` (its transform and its projection), in raw WebXR. A copy: nothing of the frame is kept.
- `centreRay(sight)`: the ray through the exact middle of the screen, in raw WebXR.
- `screenPlacer(sight, size)`: gives a function from a place in NUE to CSS pixels, or null for a place behind the camera.

## Invariants and assumptions

- **The crosshair is in the exact middle of the screen,** so its ray comes from the live projection. A phone's projection need not be symmetric, and then the camera's own axis goes through another spot.
- The view fills the whole screen, as in an AR session with a DOM overlay.

## Example

```ts
const sight = sightOf(pose.views[0]);
const { origin, direction } = centreRay(sight);
```

## Tests

`sight.test.ts`: against the camera of three.js, also with an asymmetric projection.
