# Heading-up map: parent frame contract and write timing - followup

Status: open. Two improvements to `LeafletMapOverlay`'s heading-up mode: the
parent frame it needs, and when it writes the orientation.

## Parent frame is part of the contract

- Heading-up writes `headingUpQuat(90)` into the CSS3DObject's LOCAL
  quaternion. That is true north only while `mapParent`'s world rotation is
  identity and its parent is the GPS-world scene root, which the recorder's
  `CameraFollower` provides (position only, at the scene root).
- With the default `mapParent` (the camera), the yaw lands in camera space, so
  the map's north edge is glued to the head. North-up mode rides the camera
  the same way. Nothing in the code states the assumption: the constant reads
  like a world orientation.
- The recorder passes `cameraFollower?.object3D`, which falls back to the
  camera when the follower does not exist yet. That cannot happen in the
  recorder's normal flow: `wireArScene` creates the follower at Enter-AR, and
  the map toggle can create the overlay only after that. Replay can pass the
  camera as parent, but it never enables heading-up. So this is a contract gap
  of the library surface for other apps, not a defect of the recorder.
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
  later. The recorder draws no frame in between: `onFrame` runs before
  `css3d.render`, so the first frame that shows the map already has the yaw.
- The change also retires the hidden no-op guard: the yaw would be on the
  object while it is hidden, so the test `is a no-op when the map is hidden`
  turns red by design. Rewrite that test; it is not a regression.
- Keep the hook if the live heading line
  ([heading line note](2026-12-05-2104-map-heading-line-per-fix-followup.md))
  is built: it needs one CSS rotation per frame in this overlay. Decide that
  first, then either drop the hook or say in its doc comment why it stays.

## Related

- [`leaflet-map-overlay.ts.md`](../src/visualization/leaflet-map-overlay.ts.md),
  heading-up rotation.
- [North-up map points West](2026-12-05-2215-north-up-map-not-true-north-followup.md),
  which describes the north-up map in the follower set-up only.
