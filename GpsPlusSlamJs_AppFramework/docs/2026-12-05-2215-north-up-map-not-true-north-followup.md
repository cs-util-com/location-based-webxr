# North-up map: north edge at the AR start direction, not true north - followup

Status: open. Found while fixing the heading-up map; not changed there.

## What is there

- With heading-up off, `LeafletMapOverlay` keeps the CSS3D map at its baseline
  rotation (`-π/2` about X, no yaw), so the map's north edge points along the
  scene's `-Z`. That is the direction the device faced when the AR session
  started, not true north.
- The map is world-locked and seen through the live camera, so a user looking
  at it sees "north" wherever the session happened to start. Streets on the
  map do not line up with the streets around the user.
- The heading line on the user dot is drawn relative to the map's north edge
  at the true heading, so it is consistent within the map, but not with the
  world around the map.

## Suggested fix

- Yaw the north-up map to `MapData.trueNorthAzimuthDeg` too, once an
  alignment exists. The heading-up path already does this every frame; the
  north-up path could do the same, or set it once per `render()`.
- That makes the two modes the same rotation. Decide first what north-up
  should mean in AR: north edge at true north in the world (map lines up with
  the streets), or north edge at the top of the screen (a classic 2D map,
  which needs the camera yaw instead).

## Related

- [`leaflet-map-overlay.ts.md`](../src/visualization/leaflet-map-overlay.ts.md),
  heading-up invariant.
- [Map heading line per fix](2026-12-05-2104-map-heading-line-per-fix-followup.md).
