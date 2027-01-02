# gps-event-markers.ts

## Purpose

Visualizes GPS events as 3D markers during recording and replay. Shows three types of markers:

- **Raw GPS markers (yellow)**: Added to scene root at GPS world-space coordinates; fixed forever.
- **Fused markers (cyan)**: Added to `arWorldGroup` at raw odometry coordinates. Scene-graph propagation (`arWorldGroup.matrix × odomPos`) automatically produces the correct world-space fused position when the alignment matrix changes.
- **Alignment snapshot markers (red)**: Added to scene root at $A_k \cdot p_k$ (alignment × odom at update $k$). Frozen historical beliefs — never moved retroactively.

## Public API

### Types

- `GpsEventVisualizer` — class that manages GPS event marker visualization.
- `GpsEventAccuracy` — optional `{ horizontal?: number; vertical?: number }` hint used by `addGpsEvent` to render the raw-GPS marker as a non-uniform-scaled ellipsoid (replay mode).
- `GpsMarkerSceneSource`: `{ getScene: () => THREE.Scene | null; getArWorldGroup: () => THREE.Group | null; onFusedPlaced?: (marker, capturedAt) => void }`: where the visualizer resolves its scene graph from (see `setSceneSource`). `onFusedPlaced` is called after each fused marker is added, with the time its odometry pose was read, only when `addGpsEvent` got a finite `capturedAt`; the RecorderApp registers the marker with its revisit correction there, so a drift correction re-places it (a marker before the correction's last node moves, one after it stays). A throwing hook is logged; the marker stays.

### GpsEventVisualizer Class

- `setZeroRef(zero: LatLong): void` - record that a GPS origin exists. This is a **readiness gate only**: `addGpsEvent` refuses to add markers until a zero is set. It is **NOT** used for any coordinate math - `gpsCoords` arrive already converted to metres-from-origin by the library reducer (`rawGpsPointToGpsPoint` → `calcRelativeCoordsInMeters`), frozen at record time. Consequently a stale or changed zero on this visualizer can **not** offset existing markers (contrast `RefPointVisualizer`, whose `zeroRef` IS load-bearing for lat/lon → metres conversion).
- `getZeroRef(): LatLong | null` — return the readiness-gate value (null until set).
- `addGpsEvent(gpsCoords: [x,y,z], odomPos: [x,y,z], accuracy?: GpsEventAccuracy, capturedAt?: number): void`: add markers for a GPS event. `capturedAt` is when the odometry pose was read (capture clock, ms), handed to the scene source's `onFusedPlaced` with the fused marker.
  - When `accuracy` is omitted (recording mode), the yellow raw-GPS marker is a fixed 4 cm sphere at opacity 0.3 (legacy behaviour, all existing call sites unchanged).
  - When **both** `accuracy.horizontal` and `accuracy.vertical` are positive numbers, the yellow marker becomes a unit-sphere scaled to `(h, v, h)` metres at opacity 0.13 with `renderOrder = -1` so cyan/red markers stay visible inside it.
  - Half-populated, non-positive, non-finite (`NaN`/`Infinity`), or explicit `null` accuracy falls back to the legacy fixed sphere (defensive — same policy as `accuracy-circles.ts`). `Infinity` is rejected explicitly because scaling a mesh by `Infinity` corrupts its world matrix and can crash rendering. `null` is rejected via a `== null` guard because — although the parameter type forbids it — a non-TS caller (or a nullable API response) could pass it, and destructuring `null` would throw a `TypeError`.
  - Cyan fused and red snapshot markers are NEVER affected by the `accuracy` argument.
- `addAlignmentSnapshot(nuePosition: readonly number[]): void` — add a red snapshot sphere at scene root.
- `getAlignmentSnapshotPositions(): number[][]`: return the positions of all alignment snapshots as arrays, also those recorded while the markers are off (kept in their own list, not read from the meshes).
- `setVisible(visible: boolean): void`: show/hide **all** debug markers (raw + fused + snapshot) and remember the state. Backs the recorder's `visualization.gpsAlignmentMarkers` opt-out, read once at Enter-AR (live only; replay keeps markers visible). A marker recorded while they are off gets no mesh, and a later `setVisible(true)` does not build it (the recorder sets the visibility once, before the first marker), so a session with the markers off allocates no sphere. Capture, GPS-event recording and the snapshot positions are unchanged. Default visible; `clearAll()` resets it to visible so a live opt-out never leaks into a subsequent replay on the shared singleton.
- `setOpacityScale(scale: number): void`: make the markers added from now on fainter: `scale` (0 to 1, default 1) multiplies each type's own opacity, so a snapshot still stands out from a fix. Outside the range counts as the nearest end, non-finite as 1. Like `setSceneSource` it survives `clearAll()`; who sets it puts it back to 1 when its scene ends, because the singleton is shared with the replay.
- `clearAll(): void`: remove all markers (including snapshots), drop the snapshot positions, reset counters/zero-ref, and restore visibility to the default (visible). Each fused marker is detached from its own parent (`removeFromParent`), not from the current scene source's `arWorldGroup`: the source may have changed since the marker was added (the RecorderApp points `getArWorldGroup` at a correction content group under `arWorldGroup`), and a marker left behind would linger, undisposed, in the scene.
- `getCounts(): { raw, fused, snapshots }`: count the marker meshes in the scene, alignment snapshots included; markers recorded while they are off have no mesh and are not counted, so the readout is 0 for a session with them off (the recorder's perf samples read it as a scene object count).
- `setSceneSource(source: GpsMarkerSceneSource | null): void`: point the visualizer at a non-live scene graph (desktop replay, offline e2e fixture); `null` restores the live-session default (`webxr-session`'s `getScene`/`getArWorldGroup`). Replay used to inject its scene into the webxr-session singleton (the deleted `setScene`/`setArWorldGroup` exports) so this visualizer would find it; now the replay orchestrator points the visualizer at the replay scene explicitly and restores the default on dispose. Not reset by `clearAll()`: the caller that overrode it restores it.
- `getRawMarkerWorldSizes(): Array<{ x, y, z }>` - diagnostic accessor returning the world-space bounding-box size (`THREE.Box3.setFromObject`) of each raw-GPS marker in insertion order. Read only by this module's own unit test, which verifies the accuracy-ellipsoid scaling with it; no app calls it.

### Exported Singleton

```typescript
export const gpsEventVisualizer: GpsEventVisualizer;
```

## Invariants & Assumptions

1. **Zero reference must be set** before adding GPS events — but purely as a readiness gate (see `setZeroRef` above); marker positions come from the pre-computed `gpsCoords`, not from this field.
2. **Scene must be available** (from the current scene source — the live `getScene()` by default) for raw GPS markers to be created
3. **arWorldGroup must be available** (from the current scene source — the live `getArWorldGroup()` by default) for fused markers; if unavailable, only raw GPS marker is created
4. **Raw GPS markers are immutable** — they never move after creation (scene root)
5. **Fused markers move automatically** when `applyAlignmentMatrix()` updates `arWorldGroup.matrix` — no manual repositioning needed
6. **No gl-matrix dependency** — alignment is handled entirely by Three.js scene-graph propagation

## Color Coding

| Marker Type        | Color  | Hex        | Parent         | Description                                                        |
| ------------------ | ------ | ---------- | -------------- | ------------------------------------------------------------------ |
| Raw GPS            | Yellow | `0xffff00` | scene root     | Where GPS readings were received (noisy)                           |
| Fused              | Cyan   | `0x00ffff` | `arWorldGroup` | AR odometry; alignment applied via scene-graph                     |
| Alignment Snapshot | Red    | `0xff0000` | scene root     | Frozen historical belief at alignment update $k$ ($A_k \cdot p_k$) |

## Marker Sizing

> **Sizes halved 2026-06-16.** The raw-GPS / fused / snapshot debug spheres were shrunk (`GPS_MARKER_RADIUS` 0.08 → **0.04**, `SNAPSHOT_MARKER_RADIUS` 0.1 → **0.05**) so they stop cluttering the AR scene and hiding the ref-point markers - which, in the RecorderApp, grow to double instead (`ref-point-visualizer.ts`). This framework constant renders in **both live recording and replay**, so replays of older recordings also show the smaller debug spheres (intended and accepted; a plain constant change, no live-vs-replay flag).

- **Cyan fused** and **red snapshot** spheres: fixed radius (4 cm / 5 cm), identity scale, opacity 0.3 / 0.5. Geometry is `SphereGeometry` with 12 segments; `MeshBasicMaterial` is transparent with `depthWrite: false` to prevent z-fighting.
- **Yellow raw-GPS** sphere has two rendering modes:
  - **Legacy fixed mode** (no `accuracy` arg): radius 4 cm, identity scale, opacity 0.3. Used by recording mode and any caller that does not opt in.
  - **Accuracy-aware ellipsoid mode** (`accuracy = { horizontal, vertical }` both > 0): unit-radius sphere (radius 1 m) scaled non-uniformly to `(horizontal, vertical, horizontal)` metres, opacity 0.13, `renderOrder = -1`. The lower opacity and earlier render order keep the smaller cyan / red markers visible inside large ellipsoids (e.g. 20 m altitude jumps with growing GPS accuracy in rec31). Falls back to the legacy fixed mode when the argument is `null`, or either field is missing, non-positive, or non-finite (`NaN`/`Infinity`) — the boundary check lives in `resolveEllipsoidScale()`, which uses a `== null` guard then `Number.isFinite` before the `> 0` test.

## Examples

### Basic Usage

```typescript
import { gpsEventVisualizer } from './visualization/gps-event-markers';

// 1. Set zero reference when first GPS arrives
gpsEventVisualizer.setZeroRef({ lat: 48.8566, lon: 2.3522 });

// 2. Add GPS event (coordinates in meters from zero)
gpsEventVisualizer.addGpsEvent([10.5, 2.3, 15.2], [1.0, 0.5, 2.0]);

// 2b. (Replay mode) opt in to the accuracy-aware ellipsoid:
gpsEventVisualizer.addGpsEvent([10.5, 2.3, 15.2], [1.0, 0.5, 2.0], {
  horizontal: 4.5, // 1σ horizontal accuracy in metres
  vertical: 12.0, // 1σ vertical accuracy in metres
});

// 3. No updateAlignment needed — applyAlignmentMatrix() in webxr-session.ts
//    updates arWorldGroup.matrix, and all fused markers move automatically.

// 4. Cleanup when recording stops
gpsEventVisualizer.clearAll();
```

### Integration with Store

```typescript
// Via wireStoreSubscribers() from src/composition/store-subscribers.ts
unsubscribeStore = wireStoreSubscribers(store, {
  applyAlignmentMatrix,
  gpsEventVisualizer,
  mapOverlay,
});
```

## Tests

Unit tests in `gps-event-markers.test.ts`:

- `setZeroRef / getZeroRef` — verify zero reference storage.
- `setSceneSource` — markers land in the override scene while the live getters are null (replay), `null` restores the live default, `clearAll` removes from the override scene.
- `addGpsEvent` — marker creation, colors, placement, guard checks.
- `addGpsEvent accuracy-aware ellipsoid` - non-uniform scale on the raw marker, defensive fallback on missing/non-positive accuracy, lowered opacity, `renderOrder = -1`, cyan/red unaffected.
- `scene-graph propagation` — world position via `arWorldGroup.matrix`.
- `setVisible`: hides/shows all three marker types, later-added markers get no mesh while off (and do not pop into view), and `clearAll` restores visibility (replay safety). The `markers switched off` describe pins that no mesh is allocated while off, the snapshot positions still come back, a later show builds only the markers added after it, and `clearAll` forgets the snapshot positions.
- `setOpacityScale`: one factor on every marker type, kept over `clearAll`, back to normal with 1, values out of range.
- `clearAll` — cleanup and disposal.
- `getCounts` — counter functionality.
- `marker sizing` — verify legacy 4 cm radius on default code path.
- `marker transparency` — opacity and depthWrite settings.

- `clearAll` detaches fused markers that the scene source put under a child group of `arWorldGroup` (the AR-space correction content group); fails if it only removes from the group the source names now.

## Architecture

```
Scene (GPS World Space)
├── ar-world (arWorldGroup — receives alignment matrix)
│   ├── fused-0 (cyan sphere at raw odom [1, 0.5, 2])
│   ├── fused-1 (cyan sphere at raw odom [2, 0.8, 4])
│   └── ...
├── raw-gps-0 (yellow sphere at GPS world coords)
├── raw-gps-1 (yellow sphere)
└── ...
```

Raw GPS markers show scatter/noise from GPS readings.
Fused markers show the stable AR-tracked path after alignment.
The visual difference between them demonstrates alignment quality.
