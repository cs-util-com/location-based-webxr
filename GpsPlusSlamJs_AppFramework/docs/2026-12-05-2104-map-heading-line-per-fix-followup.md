# Map heading line: drawn at the heading of the last GPS fix - followup

Status: open. The heading-up map now turns with the live camera between GPS
fixes, but the thin view-direction line on the user dot still shows the
heading of the last fix.

## What is there

- `buildMapData` (`src/visualization/map-data.ts`) sets `userHeadingDeg` from
  the latest odometry rotation, which is stored once per GPS fix.
- `drawMapData` (`src/visualization/map-overlay-draw.ts`) bakes that bearing
  into the user marker's `divIcon` HTML, and the live overlay redraws the
  marker only on `render()`, i.e. at fixes.
  - With fixes seconds apart (indoors), the line holds its direction while the
    user turns, then jumps at the next fix.
- The map itself no longer depends on `userHeadingDeg`: it yaws to
  `MapData.trueNorthAzimuthDeg` (`leaflet-map-overlay.ts`).

## Suggested fix

- In heading-up mode the line always points straight ahead of the camera, so
  it could be drawn at the live heading (camera azimuth minus true north) with
  one CSS rotation of the line element per frame, without a Leaflet redraw.
- Needs a choice first: whether a per-frame style write on the marker is worth
  it in north-up mode too, where the line is the only heading cue, and a
  measurement of that write on a phone.

## Related

- [`leaflet-map-overlay.ts.md`](../src/visualization/leaflet-map-overlay.ts.md),
  heading-up invariant.
- [`map-data.ts.md`](../src/visualization/map-data.ts.md), `userHeadingDeg` and
  `trueNorthAzimuthDeg`.
