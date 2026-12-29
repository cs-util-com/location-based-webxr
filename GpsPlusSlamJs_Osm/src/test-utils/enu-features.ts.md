# `test-utils/enu-features.ts`

## Purpose

Map features laid out in metres round one point, and the triangles of a
`NearDetailMesh` read back in the same metres, for the tests of what is drawn on
the ground near the camera.

## Public API

- `FRAME`, `BOX`: the frame round the point and 1 km of ground.
- `wayOf`, `areaOf`, `rectOf`, `nodeOf`: features from metres east and north.
- `groundOf(height)`: a ground from a function of metres.
- `trianglesOf(mesh)`: corners, colour, upward area and reach per triangle.

Not exported from the library. No error modes; test use only.
