# Heading-up map: parent frame contract and write timing - followup

Status: open. Two improvements to `LeafletMapOverlay`'s heading-up mode, found
while it was moved to a constant yaw.

## Parent frame is part of the contract

- Heading-up writes `headingUpQuat(90)` into the CSS3DObject's LOCAL
  quaternion. That is true north only while `mapParent`'s world rotation is
  identity and its parent is the GPS-world scene root, which the recorder's
  `CameraFollower` provides (position only, at the scene root).
- With the default `mapParent` (the camera), the yaw lands in camera space, so
  the map's north edge is glued to the head. North-up mode rides the camera
  the same way. The old per-fix formula wrote a local yaw too, but with a
  constant the assumption is no longer visible in the code.
- The recorder passes `cameraFollower?.object3D`, which falls back to the
  camera when the follower does not exist yet.
- Suggested fix:
  - State on the `mapParent` and `headingUp` option docs and in the sidecar
    that heading-up needs a parent at the scene root with identity rotation.
  - Decide whether the overlay should warn when heading-up is enabled with
    the camera as parent.
  - Converting the world orientation into the parent's frame every frame was
    considered and set aside: it would make heading-up counter a parent that
    north-up deliberately rides, and it costs a world-matrix read per frame
    for a set-up production does not use.

## Write timing

- The orientation is constant, so `updatePosition()` holds a flag, a guard
  and a per-frame call from the recorder's frame tick only to write it once.
- Writing it in `createCssObject` (when heading-up is on) and in
  `setHeadingUpEnabled(true)` would remove the flag, the guard and the
  per-frame call, and the yaw would land at `show()` instead of one frame
  later.
- Keep the hook if the live heading line
  ([heading line note](2026-12-05-2104-map-heading-line-per-fix-followup.md))
  is built: it needs one CSS rotation per frame in this overlay. Decide that
  first, then either drop the hook or say in its doc why it stays.

## Related

- [`leaflet-map-overlay.ts.md`](../src/visualization/leaflet-map-overlay.ts.md),
  heading-up rotation.
- [North-up map points West](2026-12-05-2215-north-up-map-not-true-north-followup.md),
  which describes the north-up map in the follower set-up only.
