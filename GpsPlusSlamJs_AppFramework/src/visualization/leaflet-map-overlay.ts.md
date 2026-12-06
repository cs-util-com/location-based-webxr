# leaflet-map-overlay.ts

## Purpose

Embeds a full interactive Leaflet map into the Three.js 3D scene via `CSS3DObject`. Replaces the old single-tile `MapOverlay` with multi-tile rendering, native pan/zoom, and live GPS trajectory layers. The trajectory (raw GPS path + accuracy circles, fused path, alignment snapshots, optional user-position dot) is drawn from a single resolved `MapData` snapshot via the shared `drawMapData` routine — the SAME routine the 2D session-summary map uses — supplied through `render(data)`. Reference-point markers are an app concept driven separately via the generic named-marker API.

## Public API

### `LeafletMapOverlay(scene, camera, options?)`

Constructor — creates an overlay instance (does not show it yet).

| Param     | Type                       | Default | Description                         |
| --------- | -------------------------- | ------- | ----------------------------------- |
| `scene`   | `THREE.Scene`              | —       | The Three.js scene                  |
| `camera`  | `THREE.Camera`             | —       | The active camera                   |
| `options` | `LeafletMapOverlayOptions` | `{}`    | Configuration overrides (see below) |

### `LeafletMapOverlayOptions`

| Field           | Type                       | Default         | Description                                                             |
| --------------- | -------------------------- | --------------- | ----------------------------------------------------------------------- |
| `mapSizePx`     | `number`                   | `600`           | Pixel dimensions of the Leaflet container                               |
| `worldSize`     | `number`                   | `10`            | World-space size in meters                                              |
| `heightOffset`  | `number`                   | `-4`            | Height below parent in meters                                           |
| `zoomLevel`     | `number`                   | `17`            | Initial Leaflet zoom level                                              |
| `tileServerUrl` | `string`                   | OSM URL         | Tile server URL template                                                |
| `mapParent`     | `THREE.Object3D`           | `camera`        | Parent node for the CSS3DObject                                         |
| `onTileError`   | `(error: unknown) => void` | `undefined`     | Callback when tile loading fails (e.g., offline)                        |
| `offscreenRoot` | `HTMLElement`              | `document.body` | DOM node for off-screen Leaflet container append                        |
| `headingUp`     | `boolean`                  | `false`         | Start in heading-up mode (rotate the map so the user heading points up) |

### Key Methods

| Method                             | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `setGpsPosition(lat, lon)`         | Set/update GPS position; centers the map (user dot is drawn from `MapData`)                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `show()`                           | Create Leaflet map + CSS3DObject; requires GPS position                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `hide()`                           | Remove CSS3DObject from scene (preserves buffered data)                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `toggle()`                         | Toggle visibility                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `render(data)`                     | Draw a full trajectory snapshot (`MapData`) via the shared `drawMapData` routine (always with `showUserPosition: true`); replaces the previous layers wholesale (buffered before `show()`). The fused path recomputes from the latest matrix, matching the summary map. In north-up mode, when `MapData.userHeadingDeg` is set, it draws a true-north view-direction line from the user dot (heading-up mode draws the dot alone); live and replay share this path.                                                               |
| `addCurrentMarker(lat, lon, name)` | Add a generic "current" named marker (red dot, popup label). App-defined semantics, used by recorder for newly observed ref-points.                                                                                                                                                                                                                                                                                                                                                                                               |
| `addPriorMarker(lat, lon, name)`   | Add a "prior" named marker (green, decorated with 📌). Used by recorder for historical ref-points loaded from prior sessions.                                                                                                                                                                                                                                                                                                                                                                                                     |
| `addPriorMarkers(markers)`         | Bulk-add prior markers.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `clearPriorMarkers()`              | Remove all prior markers; current markers untouched.                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `setZoomLevel(zoom)`               | Set zoom level (clamped 0–19)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `zoomIn()`                         | Increment zoom by 1 (clamped at max)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `zoomOut()`                        | Decrement zoom by 1 (clamped at min)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `getLeafletMap()`                  | Returns the Leaflet `L.Map` instance or `null`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `setHeadingUpEnabled(enabled)`     | Enable/disable heading-up rotation at runtime. Disabling snaps the map back to the north-up baseline immediately; a change redraws the trajectory so the heading line follows the mode.                                                                                                                                                                                                                                                                                                                                           |
| `isHeadingUpEnabled()`             | Whether heading-up rotation is currently enabled.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `updatePosition()`                 | Per-frame hook. Position follows the parent via the scene graph; this drives the heading-up rotation only. Applies `headingUpQuat(90)` once after the map is shown: the north edge points at true north of the scene root (the GPS-world NUE frame's +X), and the live camera the map is composited through turns it on screen, so the heading shown ahead of the camera is the live heading between fixes (see the heading-up invariant). Later calls skip the write. No-op when heading-up is disabled or the map is not shown. |
| `dispose()`                        | Full cleanup: hides, destroys map, clears buffers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

### Exported Constants

- `DEFAULT_LEAFLET_MAP_SIZE_PX` — 600
- `DEFAULT_WORLD_SIZE` — 8 (re-fit 2026-07-04, F1)
- `DEFAULT_HEIGHT_OFFSET` — -5 (re-fit 2026-07-04, F1)
- `DEFAULT_Z_OFFSET` — 0 (re-fit 2026-07-04, F1 — must stay 0, see the viewer-plane invariant)
- `DEFAULT_ZOOM` — 17

## Invariants & Assumptions

- `show()` is a no-op if no GPS position has been set via `setGpsPosition()`.
- The trajectory snapshot passed to `render()` is **buffered** — it can be supplied before `show()` and is drawn when the map becomes visible. Each `render()` removes the previous trajectory layers and redraws, so the live fused path "snaps" as the alignment matrix improves.
- The Leaflet container is appended to `offscreenRoot` (default: `document.body`) off-screen (`position: fixed; left: -9999px`) for Leaflet initialization. When `show()` creates the CSS3DObject, these off-screen styles are **cleared** — CSS3DRenderer positions elements via CSS transforms, which are visual-only offsets from the element's layout position. Retaining `position: fixed` with `left/top: -9999px` would push the element off-screen because the transform applies on top of that extreme offset.
- **No hardcoded CSS class names** on Leaflet markers — internal markers use empty `className` to avoid coupling to external stylesheets.
- **Ref-point marker prominence (F5-A, 2026-06-16 user feedback).** `addCurrentMarker` / `addPriorMarker` dots are sized by `REF_POINT_MARKER_SIZE_PX` (**20 px**, enlarged from 12) with a 3 px white halo + drop shadow so they are obvious on the small CSS3D minimap — the field tester reported the minimap "showed the user but not the marker" because the old 12 px dots were too small to notice. A test locks the rendered `divIcon` `iconSize` ≥ 18 px so it cannot silently shrink back.
- Trajectory colors (raw GPS yellow, fused cyan, snapshot red, user-position blue) live in the shared `map-overlay-draw.ts` / `VIS_COLORS` palette — the overlay no longer draws them itself.
- CSS3DObject scale = `worldSize / mapSizePx` so the DOM map appears at the configured world size.
- CSS3DObject is parented to `mapParent` (default: camera), positioned at `(0, heightOffset, DEFAULT_Z_OFFSET)`, rotated `−π/2` on X to lie in the XZ plane.
- **Viewer-plane invariant (F1, 2026-07-04 user feedback).** In the recorder the parent is the `CameraFollower` — camera **position** is followed (lerped), rotation stays **identity** (GPS-world-aligned). CSS3D content crossing the viewer plane (camera-space z ≥ 0) is cut off by the browser; `camera.near` cannot move that plane. The defaults must therefore satisfy `|DEFAULT_Z_OFFSET| + DEFAULT_WORLD_SIZE/√2 + 0.5 (lerp-lag) ≤ |DEFAULT_HEIGHT_OFFSET|·tan(51°)` so that **no plane corner crosses the viewer plane at any camera yaw or heading-up rotation for pitches ≥ 51°** (below that, only the region farther than `|h|·tan(pitch)` behind the camera is cut, vanishing at 51°). `DEFAULT_Z_OFFSET` must stay 0 — with a world-yaw-locked parent a non-zero offset points in a fixed compass direction, not "ahead of the user". Pinned by the invariant test in `leaflet-map-overlay.test.ts` and the property tests in `leaflet-map-overlay.property.test.ts`; final feel is gated on-device (see the 2026-07-04 plan doc, F1).
- **Heading-up rotation.** Off by default (north-up). When enabled, `updatePosition()` applies `headingUpQuat(90)` once after the map is shown (and again after re-enabling or a new CSS3DObject), then skips the write. **Why a constant:** the follower that carries the map sits at the scene root, the GPS-world NUE frame (X = North, Z = East), and the camera sits under `arWorldGroup` (the alignment) and the WebXR basis change, so its world pose already includes the alignment. True north at the scene root is +X, scene azimuth 90, whatever the alignment. The map is world-locked and composited through the live head-tracked camera, so a camera with true heading `h` has scene azimuth `h + 90` and sees bearing `h` straight ahead, on every frame, between GPS fixes too. **Why not the user heading:** it is the heading at the last GPS fix, so a yaw built from it holds the fix heading on screen while the user turns between fixes (seconds apart indoors). Before the first alignment the scene root is the odometry frame, so north points the way the session started; the alignment then turns the camera, not the map. The first alignment snaps (the alignment lerper applies its first target at once), so north jumps to true north on screen then; later alignments ease in through the lerper. Disabling restores the baseline tilt. Live-only by convention (replay stays north-up). The rotation sign (`YAW_SIGN = -1`) is device-verified.
- **Heading line in north-up mode only.** `drawTrajectory` passes `showUserHeading: !headingUp` to `drawMapData`. The line is drawn relative to the map's north edge at the heading of the last GPS fix. In heading-up mode straight ahead on the map already is the live heading, so the line would only point where the user faced at the fix, lagging every turn between fixes (90 degrees after a quarter turn). See [the follow-up note](../../docs/2026-12-05-2104-map-heading-line-per-fix-followup.md).

## Examples

```ts
import { LeafletMapOverlay } from './leaflet-map-overlay';
import { buildMapData } from './map-data';

const overlay = new LeafletMapOverlay(scene, camera, {
  mapParent: cameraFollower.object3D,
});

overlay.setGpsPosition(49.99, 8.24);
overlay.show();

// Live data from store subscribers — build a full snapshot and render it:
overlay.render(
  buildMapData({
    rawGpsPath,
    odometryPositions,
    alignmentMatrix,
    zeroRef,
    alignmentSnapshots,
  })
);

// Cleanup:
overlay.dispose();
```

## Tests

- `leaflet-map-overlay.test.ts`: unit tests covering constructor defaults, visibility toggling, GPS position, live overlays, 3D positioning, buffered data, zoom level control (setZoomLevel, zoomIn, zoomOut, clamping), tile error callback (onTileError invocation, graceful degradation, multiple errors), CSS3DObject compatibility (off-screen style clearing), dispose, and DOM hardcoding audit regressions (P5 no hardcoded classNames, P6 VIS_COLORS.USER_POSITION usage, P9 offscreenRoot option). Reference-point markers are composed on the recorder side, in `GpsPlusSlamJs_RecorderApp/src/visualization/`. The heading-up block pins the north edge at scene azimuth 90, no steering by the per-fix heading, the hidden no-op, one write instead of one per frame, and, in the app's real scene hierarchy (`createSceneHierarchy`, alignment on `arWorldGroup`), the true heading shown ahead of the camera for any pose, pitch and alignment yaw (property) and the turn between GPS fixes; plus the heading line dropped in heading-up mode and redrawn when the mode is switched, and the snap back to north-up and forth.
