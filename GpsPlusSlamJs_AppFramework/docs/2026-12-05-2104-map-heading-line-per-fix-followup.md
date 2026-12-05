# Map heading line: drawn at the heading of the last GPS fix - followup

Status: open. The heading-up map now turns with the live camera between GPS
fixes. The thin view-direction line on the user dot still shows the heading of
the last fix, so heading-up mode no longer draws it; north-up mode still draws
it, and there it holds still between fixes. Heading-up is the recorder's
default (`headingUpMap: true`), so the default live minimap now carries no
explicit heading cue beyond the map's own orientation. That makes the
suggested fix below the one that brings a heading cue back to the default map.

## What is there

- `buildMapData` (`src/visualization/map-data.ts`) sets `userHeadingDeg` from
  the latest odometry rotation, which is stored once per GPS fix.
- `drawMapData` (`src/visualization/map-overlay-draw.ts`) bakes that bearing
  into the user marker's `divIcon` HTML, relative to the map's north edge, and
  the live overlay redraws the marker only on `render()`, i.e. at fixes.
- Heading-up mode: the map yaws to `MapData.trueNorthAzimuthDeg`
  (`leaflet-map-overlay.ts`) and is seen through the live camera.
  - When the map was yawed by the per-fix heading, the line stayed screen-up
    by construction. With the map following the live camera, a line drawn at
    the fix heading points where the user faced at the fix: after a quarter
    turn between fixes it is 90 degrees off.
  - So the overlay passes `showUserHeading: false` in heading-up mode. Straight
    ahead on the map already is the heading there.
- North-up mode: the line is drawn as before. With fixes seconds apart
  (indoors), it holds its direction while the user turns, then jumps at the
  next fix.

## Suggested fix

- Draw the line at the live heading (camera azimuth minus true north) with one
  CSS rotation of the line element per frame, without a Leaflet redraw. That
  would bring the line back in heading-up mode (always straight ahead) and
  make it live in north-up mode.
- Needs a measurement first: the cost of a per-frame style write on the marker
  inside the CSS3D-composited map, on a phone.

## Related

- [`leaflet-map-overlay.ts.md`](../src/visualization/leaflet-map-overlay.ts.md),
  heading-up invariant and the heading line in north-up mode only.
- [`map-overlay-draw.ts.md`](../src/visualization/map-overlay-draw.ts.md),
  `showUserHeading`.
- [`map-data.ts.md`](../src/visualization/map-data.ts.md), `userHeadingDeg` and
  `trueNorthAzimuthDeg`.
- [North-up map not at true north](2026-12-05-2215-north-up-map-not-true-north-followup.md).
