# North-up map: north edge points West, not true north - followup

Status: open. This describes the recorder's set-up, where the map's parent is
the position-only `CameraFollower` at the scene root. With the default parent
(the camera) the map turns with the head instead; see the
[parent frame note](2026-12-06-0130-heading-up-map-parent-frame-followup.md).

## What is there

- With heading-up off, `LeafletMapOverlay` keeps the CSS3D map at its baseline
  rotation (`-π/2` about X, no yaw), so the map's north edge points along the
  scene's `-Z`.
- The map's follower sits at the scene root, which is the GPS-world NUE frame
  (X = North, Y = Up, Z = East). Scene `-Z` is therefore geographic West.
- The map is world-locked and seen through the live camera, so a user looking
  at it sees "north" toward the West, a quarter turn off. Streets on the map do
  not line up with the streets around the user.
- The heading line on the user dot is drawn relative to the map's north edge
  at the true heading, so it is consistent within the map, but not with the
  world around the map.

## Suggested fix

- Decide first what north-up should mean in AR:
  - North edge at true north in the world, so the map lines up with the
    streets. That is the heading-up rotation (`headingUpQuat(90)`), which
    makes the two modes the same.
  - North edge at the top of the screen, a classic 2D map. That needs the
    camera yaw every frame.
- Then either drop the north-up option or make it the screen-fixed map.

## Related

- [`leaflet-map-overlay.ts.md`](../src/visualization/leaflet-map-overlay.ts.md),
  heading-up rotation.
- [Map heading line per fix](2026-12-05-2104-map-heading-line-per-fix-followup.md).
