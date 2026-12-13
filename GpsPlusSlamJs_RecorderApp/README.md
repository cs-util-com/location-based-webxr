# GpsPlusSlamJs Recorder App (WebXR/Three.js)

> **Live:** deployed at **<https://gps.csutil.com/recorder/>**. It records
> reusable AR + GPS datasets — for 3D reconstruction (COLMAP / Gaussian
> splatting), alignment-quality evaluation, desktop replay, and geo-anchored
> site documentation. (Linked from the landing page as the example app to
> evaluate tracking accuracy — one of those use cases.)

> **New to the framework?** This recorder is the **full** rung of the example
> ladder (trivial → starter → full). Start smaller with the
> [`GpsPlusSlamJs_MinimalExample`](../GpsPlusSlamJs_MinimalExample/)
> (resolve-and-run) and the
> [`GpsPlusSlamJs_AnchorStarter`](../GpsPlusSlamJs_AnchorStarter/) (a readable
> persistent-GPS-anchor demo) before reading this app.

## Background on the used GpsPlusSlamJs library

**GpsPlusSlamJs** is a TypeScript library designed to fuse AR (Augmented Reality) odometry data with GPS coordinates.

- **The Problem:** AR systems (like ARCore/ARKit) provide precise local tracking but drift over time and have no concept of global coordinates (latitude/longitude). GPS provides global coordinates but is noisy and lacks precise orientation.
- **The Solution:** The library aligns the local AR coordinate system with the global GPS frame in real-time. It uses a point-set registration algorithm to continuously compute the transformation matrix between the two worlds.
- **Why this Recorder?** It captures synchronized real-world AR + GPS data — AR poses, GPS readings, device orientation, camera frames and depth, plus user-marked reference points — into a format that can be replayed deterministically. That single dataset serves several developer use cases: the resulting ZIPs are **COLMAP-conform** (the recorder emits a COLMAP `sparse/0/` model, see [`src/colmap/`](src/colmap/)), so they feed 3D reconstructions (Gaussian splatting / photogrammetry), **evaluate GPS↔AR alignment quality**, re-run sessions in desktop replay for debugging and parameter tuning without going outside for every test, and **document a site** with accurate geo-anchored photos, point clouds and reference markers. (Developing/tuning the alignment library itself is one of these use cases, not the only one.)

## ⚠️ CRITICAL: This App Uses the GpsPlusSlamJs Library

**DO NOT create a custom Redux store.** This app **MUST** use the shared GPS/AR alignment logic rather than reimplementing it.

**It reaches that logic through `gps-plus-slam-app-framework`, not through a direct core dependency.** `package.json` lists `gps-plus-slam-app-framework` and no `gps-plus-slam-js`; there is not a single direct `gps-plus-slam-js` import in `src/`. Core symbols arrive via the framework's curated re-export surface — see `state/recorder-store.ts`. Mentions of a direct core dependency further down belong to the historical bootstrap record and no longer describe this app.

### Why This Matters

1. **Replay Compatibility:** The library provides `replayActionsFromJson()` to replay recorded sessions. Custom action formats won't work.
2. **Live Alignment:** The app must visualize reference points using the library's computed alignment matrix during recording.
3. **Correct Data Structures:** The library requires specific types (`GpsPoint`, `RecordGpsEventPayload`) with computed fields like `coordinates` and `weight`.

### Required Integration Steps

1. **Add Dependency** — the framework, which re-exports what this app needs:

   ```bash
   pnpm add gps-plus-slam-app-framework
   ```

2. **Use the framework's store factory** (see `state/recorder-store.ts`):

   ```typescript
   import { createSlamAppStore } from 'gps-plus-slam-app-framework/state/create-slam-app-store';

   const store = createSlamAppStore(/* app slices, persistence, options */);
   // Persistence middleware saves actions to disk
   // App-specific state (UI, session metadata) is combined in here
   ```

3. **Use Library Actions** — through the framework's subpaths, never from the core package directly:

   ```typescript
   import {
     setZeroPos, // Set GPS zero reference (first GPS reading)
     recordGpsEvent, // Record paired AR+GPS data
     type RecordGpsEventPayload,
   } from 'gps-plus-slam-app-framework/state';
   import {
     odometryTrackingRestarted, // Handle AR tracking loss
     calcRelativeCoordsInMeters,
     type GpsPoint,
   } from 'gps-plus-slam-app-framework/core';
   ```

4. **Subscribe to Alignment Matrix:**
   ```typescript
   store.subscribe(() => {
     const state = store.getState();
     if (state.gpsData?.gpsEvents?.alignmentMatrix) {
       applyAlignmentMatrix(state.gpsData.gpsEvents.alignmentMatrix);
     }
   });
   ```

See "Library Integration Requirements" section below for complete details.

## Overview

This application serves as a dedicated testbed and data recorder for the `GpsPlusSlamJs` library. It utilizes WebXR and Three.js to capture real-world AR sessions combined with GPS data.

**Key Goals:**

- **Data Collection:** Record high-fidelity session data for offline replay.
- **Deterministic Testing:** Enable Redux-based replay of sessions to verify library logic.
- **Parameter Tuning:** Allow developers to fine-tune alignment parameters against real recorded scenarios.

## Non-Goals

- **No on-device parameter optimization:** All heavy analysis runs on desktop.
- **No account/login, no network sync:** Purely local files.

---

## Application State Machine

The app follows a strict state machine. There are two branches from the initial SETUP state: the **Recording workflow** (AR-capable device) and the **Replay workflow** (desktop / no WebXR).

### States

```
                              ┌──────────────┐     ┌──────────────┐     ┌──────────────┐
                         ┌───▶│   AR_READY   │────▶│  RECORDING   │────▶│   SUMMARY    │
                         │    └──────────────┘     └──────────────┘     └──────────────┘
                         │    (WebXR supported)                                │
┌──────────────┐         │                                                     ▼
│    SETUP     │─────────┤                                              (Reload page)
└──────────────┘         │
                         │    (WebXR NOT supported — auto-switch)
                         │    ┌──────────────┐     ┌──────────────┐
                         └───▶│ REPLAY_SETUP │────▶│  REPLAYING   │
                              └──────────────┘     └──────────────┘
                                                     │ ▲ (pause/resume)
                                                     └─┘
```

#### Recording States (AR-capable device)

| State         | Description                                                                     | Entry Condition                                           | Available Actions                                           |
| ------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------- | ----------------------------------------------------------- |
| **SETUP**     | Initial state. User configures folder, scenario, and grants permissions.        | App launch                                                | Select folder, choose scenario, grant permissions, Enter AR |
| **AR_READY**  | AR session active, camera feed visible. Ready to begin recording.               | User clicks "Enter AR" and XR session starts successfully | Start Recording, Toggle Map                                 |
| **RECORDING** | Actively recording GPS+AR data to disk.                                         | User clicks "Start Recording"                             | Stop Recording, Mark Ref Point, Toggle Map                  |
| **SUMMARY**   | Recording ended. Shows session summary and validation data. **Terminal state.** | User clicks "Stop Recording"                              | View logs, Export data, Reload page (for new recording)     |

#### Replay States (desktop / no WebXR)

| State            | Description                                                                               | Entry Condition                                      | Available Actions                                          |
| ---------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------- | ---------------------------------------------------------- |
| **REPLAY_SETUP** | Auto-entered when WebXR is not supported. User selects a folder, scenario, and session.   | `isWebXRSupported()` returns `false` during SETUP    | Open folder, select scenario, select session, Start Replay |
| **REPLAYING**    | Timed dispatch of recorded actions into the store. Three.js visualizes the session in 3D. | User clicks "Start Replay" after selecting a session | Play, Pause, Resume, change speed, toggle camera mode      |

### State Transitions

#### Recording Transitions

1. **SETUP → AR_READY**: Triggered by "Enter AR" button
   - Preconditions: Folder selected, scenario configured, mandatory permissions granted
   - Actions: Hide setup modal, initialize WebXR session, show AR controls
   - UI Change: Show "Start Recording" button (NOT Stop button)

2. **AR_READY → RECORDING**: Triggered by "Start Recording" button
   - Preconditions: AR session active
   - Actions: Create new store, start GPS/orientation watches, start image/depth capture, dispatch `startSession`
   - UI Change: Hide "Start Recording", show "Stop" button + pulsing indicator + ref point button

3. **RECORDING → SUMMARY**: Triggered by "Stop Recording" button
   - Actions: Stop all sensors/captures, dispatch `endSession`, cleanup subscriptions, compute summary stats
   - UI Change: Show Session Summary overlay with stats, logs, and validation info

4. **SUMMARY → (new session)**: User reloads page
   - No in-app "restart" button - this is intentional
   - Rationale: After stopping, the user's focus shifts to analyzing the recorded data. Starting a new recording is a distinct workflow that benefits from a clean slate (fresh permissions check, re-select scenario, etc.)

#### Replay Transitions

5. **SETUP → REPLAY_SETUP**: Automatic when `isWebXRSupported()` returns `false`
   - No error shown — the setup modal content is replaced with a replay-focused UX
   - Actions: Hide "Grant Permissions" section, hide "Enter AR" button, show scenario/session browser
   - UI Change: "Open Previous Recordings Folder" becomes the primary entry point

6. **REPLAY_SETUP → REPLAYING**: Triggered by "Start Replay" button
   - Preconditions: Folder selected, scenario selected, session selected
   - Actions: Load zip into memory, create store with `NullStorageBackend`, initialize replay Three.js scene (`initReplayScene()`), start cancellable async replay controller
   - UI Change: Show replay canvas with Three.js visualization, playback controls (play/pause, speed), camera mode toggle

### UI Elements per State

#### Recording Mode

| UI Element          | SETUP              | AR_READY                          | RECORDING              | SUMMARY                 |
| ------------------- | ------------------ | --------------------------------- | ---------------------- | ----------------------- |
| Setup Modal         | ✅ Visible         | ❌ Hidden                         | ❌ Hidden              | ❌ Hidden               |
| AR Canvas           | ❌ Hidden          | ✅ Visible                        | ✅ Visible             | ✅ Visible (background) |
| Start Recording btn | ❌ Hidden          | ✅ Visible                        | ❌ Hidden              | ❌ Hidden               |
| Stop Recording btn  | ❌ Hidden          | ❌ Hidden                         | ✅ Visible             | ❌ Hidden               |
| Recording Indicator | ❌ Hidden          | ❌ Hidden                         | ✅ Pulsing             | ❌ Hidden               |
| Ref Point btn       | ❌ Hidden          | ❌ Hidden                         | ✅ Visible             | ❌ Hidden               |
| Map btn             | ❌ Hidden          | ✅ Visible                        | ✅ Visible             | ❌ Hidden               |
| Summary Panel       | ❌ Hidden          | ❌ Hidden                         | ❌ Hidden              | ✅ Visible              |
| Status Text         | "Select folder..." | "AR active - Tap Start to record" | "Recording: {session}" | (in summary panel)      |

#### Replay Mode

| UI Element         | REPLAY_SETUP                            | REPLAYING                                |
| ------------------ | --------------------------------------- | ---------------------------------------- |
| Setup Modal        | ✅ Visible (replay variant)             | ❌ Hidden                                |
| Replay Canvas      | ❌ Hidden                               | ✅ Visible (standard Three.js, no WebXR) |
| Scenario Dropdown  | ✅ Visible                              | ❌ Hidden                                |
| Session List       | ✅ Visible (after scenario selected)    | ❌ Hidden                                |
| Speed Presets      | ❌ Hidden                               | ✅ Visible (0.1×–10× presets)            |
| Start Replay btn   | ✅ Visible (enabled after session pick) | ❌ Hidden                                |
| Play/Pause btn     | ❌ Hidden                               | ✅ Visible                               |
| Camera Mode Toggle | ❌ Hidden                               | ✅ Visible ("🔄 Orbit" / "🎮 Free Fly")  |
| Replay Progress    | ❌ Hidden                               | ✅ Visible ("Action 45/111")             |
| Map btn            | ❌ Hidden                               | ✅ Visible                               |
| Status Text        | "Select a recording to replay"          | "Replaying: {session} at {speed}x"       |

### Session Summary Panel (SUMMARY State)

When recording stops, display a summary overlay with:

1. **Session Stats:**
   - Duration (start time → end time)
   - GPS events recorded (count)
   - Reference points marked (count)
   - Images captured (count)
   - Depth samples taken (count)

2. **Error Log:**
   - GPS errors encountered
   - Image write failures
   - Tracking loss events
   - Any other warnings/errors from the session

3. **Quick Validation:**
   - First/last GPS coordinates
   - Total distance traveled (computed from odometry positions)
   - Alignment matrix status (valid/invalid)

4. **Actions:**
   - "View Full Logs" - Expands to scrollable detailed log view
   - "New Recording" - Returns to a fresh setup screen without a reload (the folder permission is kept)

### Incomplete Zips (SETUP State)

A recording is written to the browser's own storage (OPFS) while it runs and into the zip file picked at Start. The recorder lists each recording until a read-back of the picked zip proves it complete; Stop takes it off the list only then. Anything still listed when the setup screen opens shows on a blocking sheet, and Enter AR stays disabled until each recording has a decision (the hint says "Checking for incomplete zips…" until the list has been read). A Start tapped while the list is still unknown starts nothing: it shows "Checking for incomplete zips…" and reads the list again, then says to tap Start again once no zip waits for a decision (or asks for that decision first):

- **Zip incomplete:** recordings the list knows. "Complete zip" appends only missing entries in place into the same picked file when its central directory parses cleanly and every existing entry matches in size (falling back to a full rebuild with carry-over otherwise); "Save as a new file" writes a complete zip elsewhere (including `refPoints/` and COLMAP `sparse/` derived from the browser copy's actions) and carries the old zip's `qr/` and session log files over when the old file can still be read, or says to keep both.
- **Status unknown, maybe complete:** recording folders without a list entry, from before the recorder kept the list. Their zip may well be complete; unmatched cards show a UTC filename hint derived from the 15 minutes before Start.
- **Match zips on the phone:** "Pick zips folder" (`showDirectoryPicker({ mode: 'read' })`) and "Pick zip files" (`showOpenFilePicker({ multiple: true })`) scan the zips read-only, matching each recording by byte-equal `actions/000001.json` and comparing every session file's path and uncompressed size against the zip's central directory (with progress while indexing recordings, reading session files, and checking zips, plus Cancel while keeping the sheet usable). Matching sorts the cards:
  - **Zip complete:** every file of the browser copy is in the matched zip with equal size, or only the bare highest-numbered `recording/endSession` marker is missing. Such a card needs no decision and is not listed: once a scan has finished (not cancelled), each complete copy is freed by itself, one at a time, with no button and no confirm, via `releaseUnfinished` with a `matched-zip` proof (subject to the same `grown`, `no-metadata`, `locked`, and `recording` refusals as a verified write; starting any write clears the match so a card can only be freed after a fresh match). The sheet shows "Freeing complete copies, N left…" meanwhile, with Stop, which ends the free at once (a release already started finishes; the rest wait for the next finished scan), then "N recordings were complete in their zip and were freed". No copy is freed while a scan runs (a running scan only upgrades matches, so a card may still show "complete" for a zip since replaced by an older copy), and a cancelled scan frees nothing: its complete copies wait for the next finished scan. A free held off by a zip being written or a copy being deleted runs once that ends and no "Complete all" guide is open, and a pick that resolves meanwhile starts no scan and says why. Stop also cuts short the zip read of the copy in progress, which then frees nothing and waits too. Each matched zip is read again just before its browser copy is deleted, so a zip since replaced by an older copy or deleted frees nothing: the card comes back into the list with the new result and asks for the zip to be picked again. That read gives up after 20 s without progress (a stalled file), counted for each card on its own, so a large recording read slowly is still freed and one stalled copy does not keep the others; a card whose read gave up, or whose release was refused, is listed under "Zip complete, copy kept" with the reason and is tried again after the next scan. A release that fails after the copy was marked for deletion counts as freed: part of the browser copy may be gone already, and the rest is removed the next time the recorder checks for incomplete zips.
  - **Zip misses files:** shows the matched zip's real filename and how many images or files are missing. "Complete zip" writes through the per-file path (asking `requestPermission({ mode: 'readwrite' })` first when the zip came from "Pick zip files", and never writing through a picked directory).
  - **No zip found:** only for recordings that were actually compared; keeps the card's existing actions and UTC name hint.
  - **Could not compare:** recordings skipped from comparison because their folder could not be opened, their first action cannot be read, or more than one recording shares byte-equal first actions.
- **"Accept loss"** (one card, or all from the foot) deletes the browser copy after a tick in a confirm dialog; the card shows "Deleting…" until it is done.
- **A delete that fails partway:** every release first marks the recording released in the list, then deletes its browser copy. A failure before that mark deletes nothing: the card stays with the reason and can be tried again. A failure after it may have removed part of the copy, so the card is decided (a completed zip says its zip is complete, an accepted loss stays accepted) and says that the rest is removed the next time the recorder checks for incomplete zips, which the load's repair does.
- "Complete all" walks the open cards that still need rewriting one by one and stops at the first that is cancelled or fails, naming it.

The browser may clear its storage at any time, so the sheet comes first: a zip completed from the browser copy is the only way back to a recording whose final save failed.

### Permission Flow

Permissions are requested in the **SETUP** state before entering AR:

1. **Check Phase** (on app load):
   - Check file storage permission state (shown first - most common failure point)
   - Check WebXR support (via `navigator.xr.isSessionSupported`)
   - Check geolocation permission state (via Permissions API)
   - Check camera permission state (via Permissions API)
   - Check device orientation permission state
   - Display status for each in the setup modal
   - Note: WebXR depth-sensing permission cannot be checked without starting a session

2. **Folder Selection Phase** (on "Select Folder" button):
   - Request folder access via `showDirectoryPicker({ mode: 'readwrite' })`
   - **Verify Write Access via Probe Test:**
     - Create a temporary test file in the selected folder
     - Write test content and close the file
     - Delete the test file
     - If any step fails, show error: "Folder is read-only. Please select a different folder."
   - Mark file storage as "granted" only if write probe succeeds
   - **Important:** Some Android devices grant read-only access despite requesting readwrite mode

3. **Request Phase** (on "Grant Permissions" button):
   - Request geolocation (triggers browser prompt)
   - Request camera (triggers browser prompt)
   - Request orientation (iOS only, triggers prompt)
   - **Request WebXR + Depth via Probe Session:**
     - Start a probe XR session with the same options as the real session:
       - `requiredFeatures: ['local-floor']`
       - `optionalFeatures: ['dom-overlay', 'depth-sensing']`
       - `depthSensing: { usagePreference: ['cpu-optimized'], ... }`
     - This triggers the ARCore/ARKit "create 3D map" permission prompt
     - End the probe session immediately after it starts
     - Mark WebXR as "granted" if session started successfully
     - **Important:** The permission persists in the browser - subsequent `requestSession()` calls won't re-prompt

4. **Enter AR Phase** (on "Enter AR" button):
   - All mandatory permissions should already be granted (including depth via probe)
   - Start the real XR session - no additional prompts expected
   - If probe was successful, depth-sensing will be available
   - If user denied during probe, proceed without depth (it's optional)

**Write Failure Handling:**

- If writes fail during recording, show toast notification: "⚠️ Save failed - check folder permissions"
- Failed writes are tracked and displayed in the Session Summary panel
- Files may be created with 0 bytes if file creation succeeds but writing fails

**Edge Cases:**

- If user denies the probe session, mark WebXR as denied and disable "Enter AR"
- If device doesn't support depth-sensing, the probe still succeeds (depth is optional)
- If probe session fails for other reasons (e.g., hardware busy), allow retry
- If folder write verification fails, allow user to re-select a different folder

---

## Replay Mode

When `isWebXRSupported()` returns `false` (desktop browsers **and iOS**, where browsers do not provide `immersive-ar` at all), the app automatically switches to a **Replay Mode** — no dead-end. The setup modal is replaced with a replay-focused UX for loading and replaying previously recorded sessions in an interactive 3D visualization. This enables desktop-based debugging, UX verification, and parameter tuning without an AR device.

To avoid leaving mobile users confused about why recording is unavailable, a prominent **unsupported-platform notice** (`#unsupported-platform-notice`, revealed by `showUnsupportedPlatformNotice()`) explains the cause (the browser lacks the AR camera tracking the recorder needs - notably iOS) and the fix (open the app in **Chrome on Android** with ARCore), while making clear that replay still works on the current device. **Recording is supported only on Chromium-based browsers on Android with WebXR `immersive-ar` (ARCore).**

### Design Decisions

| Area                | Decision                                                    | Key Detail                                                                                                      |
| ------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| **Entry**           | Auto-switch when WebXR not supported                        | Setup modal replaced with replay UX; a prominent unsupported-platform notice explains why recording is off (D1) |
| **Replay engine**   | Cancellable async replay controller                         | Async loop with `AbortController`; play/pause/resume; speed as closure variable                                 |
| **Playback speed**  | Adjustable during playback (0.1x–10x)                       | Preset buttons (0.1x, 0.2x, 0.5x, 1x, 2x, 5x, 10x)                                                              |
| **Scene init**      | Separate `initReplayScene()` in `src/ar/replay-scene.ts`    | Reuses `createSceneHierarchy()`; standard `WebGLRenderer` + `requestAnimationFrame` loop                        |
| **Camera**          | `OrbitControls` + FPS toggle (`PointerLockControls` + WASD) | Camera in `scene` root (not `arWorldGroup`); orbit auto-follows latest GPS event                                |
| **Session browser** | Scenario dropdown + session list                            | Reuses `listScenarios()`, `loadSessionMetadata()`, enumerates `*.zip` files                                     |

### Live vs. Replay Comparison

| Aspect      | Live AR Mode                                 | Replay Mode                                   |
| ----------- | -------------------------------------------- | --------------------------------------------- |
| Render loop | `renderer.xr.setAnimationLoop()`             | `requestAnimationFrame()`                     |
| Camera      | WebXR `XRViewerPose` (inside `arWorldGroup`) | OrbitControls / FPS (in `scene` root)         |
| Store       | `OpfsStorageBackend`                         | `NullStorageBackend`                          |
| Actions     | GPS sensor + AR pose callbacks               | Zip → `loadActionsFromZip()` → timed dispatch |

All existing store subscribers (alignment matrix, `GpsEventVisualizer`, `RefPointVisualizer`) work unchanged — they react to dispatched actions identically in both modes. Replay also wires the revisit correction registry in `wireRecorderLayers` so recorded `gpsData/revisitCorrectionReceived` actions re-place the frame tiles and the fused GPS markers and update the alignment as in live mode (`revisitCorrection.enabled` gates only the live worker feed, not replay; replay draws no QR debug objects). One known difference: for a recording that was not the first in its AR session, live bounds re-placement to the segments of that recording (`minSegment`), while a replay starts a fresh registry without that bound, so an object placed in its first moment can move in the replay and not live. Checking **Ignore loop closures** in the replay setup drops recorded `gpsData/revisitCorrectionReceived` actions at replay start so the session replays without loop-closure drift corrections (relocalizations still apply); with the stats overlay on, its revisit row then says how many it ignored. The checkbox is read at each replay start, a tour played from the map browser included.

### Future Enhancement

Redux DevTools export — convert zip action logs to DevTools-importable format for state inspection. DevTools time-travel doesn't trigger `store.subscribe()` (no 3D updates), but is useful for debugging state at specific action points.

---

## Library Integration Requirements

### Understanding the Two Coordinate Frames

**Critical Concept:** AR and GPS operate in different coordinate systems. Understanding this separation is essential.

#### 1. AR Local Frame (Odometry Space)

- **Origin:** Arbitrary point where the AR session started
- **Source:** WebXR's `XRViewerPose` from `frame.getViewerPose(referenceSpace)`
- **Characteristics:** Millimeter-precise relative tracking, but drifts over time and has no concept of GPS coordinates

#### 2. GPS World Frame (Global Space)

- **Origin:** The first GPS position received (the "zero" reference)
- **Source:** Computed by the GpsPlusSlamJs library
- **Characteristics:** Globally anchored (latitude/longitude), meter-level precision, aligned with compass directions

The library computes an **AlignmentMatrix** that transforms the AR local frame into the GPS world frame.

### Three.js Scene Hierarchy (MANDATORY)

**DO NOT apply the alignment matrix directly to the camera.** This breaks the ability to read raw AR poses.

**Required scene structure:**

```typescript
// Create scene (represents GPS world space)
const scene = new THREE.Scene();

// Create AR world group (represents AR local space)
// This group will be transformed by the library's alignment matrix
const arWorldGroup = new THREE.Group();
arWorldGroup.name = 'ar-world';
scene.add(arWorldGroup);

// Camera lives INSIDE arWorldGroup
// Its local transform = raw AR pose from WebXR
const camera = new THREE.PerspectiveCamera(...);
arWorldGroup.add(camera);

// AR-tracked content (planes, etc.) also goes in arWorldGroup
const arContent = new THREE.Group();
arWorldGroup.add(arContent);

// GPS-anchored content (reference point spheres) goes directly in scene
const gpsContent = new THREE.Group();
scene.add(gpsContent);
```

**Applying the alignment matrix:**

```typescript
function applyAlignmentMatrix(matrix: mat4): void {
  const threeMatrix = new THREE.Matrix4();
  threeMatrix.fromArray(matrix);
  arWorldGroup.matrix.copy(threeMatrix);
  arWorldGroup.matrixAutoUpdate = false;
  arWorldGroup.updateMatrixWorld(true);
}
```

### GPS Event Triggers Recording (MANDATORY Data Flow)

**DO NOT record AR poses on every frame.** This creates massive logs and unpaired data.

**Correct pattern:**

```
GPS Event Arrives → Read Current AR Pose → Dispatch Single Combined Action
```

**Implementation:**

```typescript
// WebXR module: Store latest AR pose every frame
let latestArPose: {
  position: Vector3;
  rotation: Quaternion;
  timestamp: number;
} | null = null;

function onXRFrame(frame: XRFrame): void {
  const pose = frame.getViewerPose(referenceSpace);
  if (pose) {
    latestArPose = {
      // WebXR uses right-handed Y-up coordinates (same as Three.js and Unity)
      // Vector3 format: [x, y, z]
      position: [
        pose.transform.position.x,
        pose.transform.position.y,
        pose.transform.position.z,
      ],
      // Quaternion format: [x, y, z, w] (same as library expects)
      rotation: [
        pose.transform.orientation.x,
        pose.transform.orientation.y,
        pose.transform.orientation.z,
        pose.transform.orientation.w,
      ],
      timestamp: performance.now(),
    };
  }
  // DO NOT dispatch action here - only store the pose
}

// Export function to read latest pose
export function getCurrentArPose() {
  return latestArPose;
}

// GPS module: When GPS arrives, get AR pose and dispatch combined action
function onGpsPosition(position: GeolocationPosition): void {
  const arPose = getCurrentArPose();
  if (!arPose) return;

  const state = store.getState();

  // Set zero reference on first GPS
  if (!state.gpsData?.zero) {
    store.dispatch(
      setZeroPos({
        lat: position.coords.latitude,
        lon: position.coords.longitude,
      })
    );
  }

  const zeroRef = store.getState().gpsData!.zero;

  // Construct library-compatible GpsPoint
  const coords = calcRelativeCoordsInMeters(
    { lat: position.coords.latitude, lon: position.coords.longitude },
    zeroRef
  );

  const gpsPoint: GpsPoint = {
    id: `gps-${Date.now()}`,
    zeroRef,
    latitude: position.coords.latitude,
    longitude: position.coords.longitude,
    altitude: position.coords.altitude ?? undefined,
    latLongAccuracy: position.coords.accuracy,
    coordinates: [coords.x, coords.y, coords.z],
    weight: 1 / Math.max(position.coords.accuracy, 1),
    timestamp: position.timestamp,
    deviceRotation: deviceOrientation
      ? eulerToQuaternion(
          deviceOrientation.alpha,
          deviceOrientation.beta,
          deviceOrientation.gamma
        )
      : undefined,
  };

  // Dispatch single combined action
  store.dispatch(
    recordGpsEvent({
      odomPosition: arPose.position,
      odomRotation: arPose.rotation,
      gpsPoint,
    })
  );
}
```

### Device Orientation to Quaternion Conversion

**DO NOT use identity quaternion `[0,0,0,1]` placeholder.**

```typescript
import { quat } from 'gl-matrix';

function eulerToQuaternion(
  alpha: number, // Z-axis rotation (compass heading)
  beta: number, // X-axis rotation (tilt forward/back)
  gamma: number // Y-axis rotation (tilt left/right)
): [number, number, number, number] {
  // DeviceOrientation uses ZXY Tait-Bryan angles in degrees
  const alphaRad = (alpha * Math.PI) / 180;
  const betaRad = (beta * Math.PI) / 180;
  const gammaRad = (gamma * Math.PI) / 180;

  // Create rotation quaternions for each axis
  const qZ = quat.setAxisAngle(quat.create(), [0, 0, 1], alphaRad);
  const qX = quat.setAxisAngle(quat.create(), [1, 0, 0], betaRad);
  const qY = quat.setAxisAngle(quat.create(), [0, 1, 0], gammaRad);

  // Combine in ZXY order: apply Z first, then X, then Y
  // For quaternions, this is right-to-left: qY * qX * qZ
  const q = quat.create();
  quat.multiply(q, qY, qX);
  quat.multiply(q, q, qZ);

  return [q[0], q[1], q[2], q[3]];
}
```

### AR Tracking Loss Handling

When AR tracking is lost and resumes, the system automatically handles alignment correction:

```typescript
// Tracking store + callbacks ride into initAR as ONE callbacks group
// (the framework's pre-init setters were folded into initAR):
await initAR(container, isolationOptions, sessionFeatures, {
  tracking: {
    store,
    onLost: () => {
      updateArInfo('⚠️ LOST');
      showError('AR tracking lost. Try moving to a well-lit area...');
    },
    onRestarted: (payload) => {
      store.dispatch(odometryTrackingRestarted(payload));
      log.info('AR tracking restarted — alignment correction dispatched');
    },
    onRecovered: () => {
      updateArInfo('');
      log.info('AR tracking recovered (same coordinate frame)');
    },
  },
});
```

The `tracking` Redux slice (driven by `webxr-session.ts` during `initAR()`) detects tracking loss via null poses and listens for `XRReferenceSpace` `reset` events to distinguish:

- **Case 1 (seamless recovery):** No origin change → keep all data, clear UI warning
- **Case 2 (relocalization):** Origin reset → dispatch `odometryTrackingRestarted` to accumulate offsets and clear stale trajectory data

---

## Requirements & Ideas

### Data Capture

- **Images:** Capture downsized, compressed JPG screenshots from the AR feed on a regular interval (one a second by default, 250 ms to 10 s in Settings).
  - _Trade-off of the 1 s default:_ about twice the photos per recording of a 2 s interval (bigger zips, more frame tiles), for revisit corrections that come earlier and fit better when "Correct drift on revisits" is on (it is off by default): the revisit correction takes at most one capture a second, so a 2 s interval leaves every other check unused. The photo cost holds with the correction off too.
  - _Gaussian splatting preset:_ the image section of Settings has a "Capture for Gaussian splatting" button that sets the interval to 250 ms, the size to a third of the camera's and the quality to 0.7, and a "Default image capture" button that sets those three back to 1 s, half size and 0.7; both are greyed out while image capture is off. Its hint gives the cost: images at about four times the rate of the default at a smaller size, and the recording and the frame tiles grow with the rate. With the live tile cap at its default of 100, the tiles cover about 25 s of walking instead of 100 s, and replay draws about four times as many tiles. With "Correct drift on revisits" on, the extra images are recorded but not posted to the revisit correction, which still takes about one capture a second.
  - _Constraint:_ Must be efficient. If live feed capture is too performance-heavy, this feature may be dropped.
  - _Mechanism:_ Dispatch a Redux action upon capture to record the timestamp and link it to the store state (especially the user's pose) for replay.
- **Depth/Points:** Sample confident 3D points from the AR depth system every second.
  - _Storage:_ Include point data directly in dispatched Redux actions.
  - _Rationale:_ At 1 Hz with a configurable N×N grid (default 3×3 = 9 points, max 10×10 = 100 points), each sample is ~1-2 KB. Embedding data in actions enables full replay: integration tests can process depth data as if running a live session, without needing to resolve external file references.
- **Sensors:** Include device orientation and compass data with every GPS event dispatched to the store.
- **General:** All dispatched Redux actions are persisted to disk to ensure no data loss.

### Recording Format & Folder Layout

- **Action Logs:** One file per action (e.g., timestamped NDJSON).
  - _TODO:_ Research Redux Toolkit best practices for persisting action streams.
- **Manifest / Metadata:** No separate manifest file. Session metadata (device info, date, user-entered notes) is dispatched as an action at the start of each recording, persisted like all other actions.
- **Folder Structure:**
  - User picks a root folder via `showDirectoryPicker()`.
  - Structure: `<RootFolder>/<ScenarioName>/`
    - Example: `Paris Eiffeltower/`
  - Each scenario folder contains:
    - `refPoints/` — Reference point definitions (one JSON file per reference point)
      - `pointA.json`, `pointB.json`, etc.
      - Each file matches the `RefPointDefinition` schema: `{ id, name, createdAt, observations: [...] }`
    - `<SessionTimestamp>/` — Individual recording sessions
      - Example: `recording-2025-02-28_14-30-11utc/`
      - `actions/` — Redux action log files (session-specific actions only)
      - `frames/` — Captured JPG images for this session

### Scenarios & Sessions

- **Scenario:** A named group of recordings covering the same physical area and reference points (e.g., "Paris Eiffeltower recordings").
  - When starting a new recording, the user chooses to create a new scenario or add to an existing one.
- **Session:** A single recording within a scenario, named by UTC timestamp (e.g., `recording-2025-02-28_14-30-11utc`).

### Ground Truth & Validation

- **Reference Points:** The app must allow the user to define and mark specific physical locations as "Reference Point X" (e.g., Ref A, Ref B) during a recording session.
  - _Stored Data:_
    - **Scenario-level storage:** Each reference point gets its own JSON file in `/<ScenarioName>/refPoints/`
    - File naming: `<pointId>.json` (e.g., `pointA.json`, `benchCorner.json`)
    - Each file tracks ALL observations of that reference point across sessions
    - Redux actions during recording: Still dispatch actions for replay, but also persist to scenario refPoints folder
  - _Workflow:_
    1. The user identifies a physical landmark that can be revisited precisely (e.g., a specific corner of a park bench, a statue base).
    2. The user places the device in a specific, reproducible position and orientation against this landmark.
    3. The user triggers a "Mark Reference Point" action in the UI and selects an ID from a suggested list or creates a new one.
    4. **On marking:** App writes/updates `/<ScenarioName>/refPoints/<pointId>.json` with observation data from current session
  - _Reference Point Suggestions:_
    - The app loads reference point names from existing `*.json` files in `/<ScenarioName>/refPoints/` directory
    - Displays list of previously used reference point names to avoid typos and ensure consistency.
  - _**CRITICAL: Reference Point Visualization**_ (This was missing in initial implementations):
    - **When recording starts:** The app MUST load all reference points from the scenario's `refPoints/` directory.
    - **How to load:**
      1. Access the `/<ScenarioName>/refPoints/` directory handle
      2. Enumerate all `*.json` files in the directory
      3. Read and parse each JSON file to get reference point definitions
      4. Each file contains GPS coordinates and observation history across all sessions
    - **How to visualize:**
      1. Create Three.js sphere meshes for each prior reference point
      2. Position spheres at GPS coordinates (convert lat/lon to meters from zero reference using `calcRelativeCoordsInMeters`)
      3. **IMPORTANT:** Add spheres to `scene` (GPS world space), NOT to `arWorldGroup` (AR local space)
      4. Use color coding: Green for prior sessions, Red for current session
      5. Optional: Add text labels showing reference point IDs
    - **When to update visualization:**
      - Subscribe to store updates: `store.subscribe(() => { ... })`
      - When alignment matrix changes, spheres automatically align (they're in GPS world space)
      - When user marks new ref point in current session, add red sphere immediately
    - <a id="where-a-reference-point-is-shown"></a>**Where a reference point is shown** (the sphere, the live map dot and the summary map dot, one rule for all three, `src/state/ref-point-display.ts`):
      - A live mark is one with the raw AR pose it was marked at and the time that pose was read. Four rules place it:
        - A covered mark (a revisit drift correction reaches past its time: the segment that holds the time has two nodes or more and one after it) is shown at its corrected pose: the current alignment times that pose, corrected by the library's revisit map for its time. So it stays on the marked spot while the alignment and the drift correction change, like the AR content.
        - An uncovered mark is shown at its snapshot, the fused place taken at the mark: before a correction covers its time, the current alignment has followed GPS along the recent drifted path and would put the old pose off by the drift since the mark.
        - An uncovered mark without a snapshot (made while there was no alignment or zero) is shown at its uncorrected pose under the current alignment, which matches the AR scene and is the rule that takes over once a correction covers it.
        - With "revisit alignment" off, no correction covers a mark, so a mark is shown at its snapshot (without one, at its uncorrected pose, as above).
      - The recording keeps the fused place taken at the mark unchanged.
      - An imported point, a mark without a pose, a mark from before an odometry frame move (a tracking restart, a loop closure, a relocalization or an origin reset) and every point while there is no alignment stay at their recorded place.
      - The place is derived from the store on read, so a replay shows it where the live session did, with one exception: the recorded corrections and alignment come back with the actions, but an origin reset is not recorded, so a replay counts fewer frame moves, and a mark made before an origin reset that no recorded frame move follows shows at its pose there instead of its snapshot.
    - **Purpose of visualization:**
      1. **Live Tracking Feedback:** Shows the user how well the current alignment matches prior sessions. If green spheres (prior ref points) appear in the expected physical locations, the alignment is good.
      2. **Memory Aid:** Reminds the user where reference points were created in earlier runs so they can navigate back and mark them again.
  - _Implementation Details for Reference Points:_
    - **Dual Storage Strategy:**
      1. **Redux actions:** Still dispatch actions during recording for replay compatibility (use `add2dImage` with `"ref-point:{id}"` pattern)
      2. **Scenario JSON files:** Simultaneously write to `/<ScenarioName>/refPoints/<pointId>.json` for easy cross-session loading
    - **Reference Point JSON Schema:**

      ```typescript
      interface RefPointDefinition {
        id: string; // e.g., "pointA", "benchCorner"
        name: string; // Human-readable name
        createdAt: number; // First observation timestamp
        observations: RefPointObservation[]; // All observations across sessions
      }

      interface RefPointObservation {
        sessionId: string; // e.g., "recording-2025-02-28_14-30-11utc"
        timestamp: number; // When marked in this session
        arPose: { position: Vector3; rotation: Quaternion };
        gpsPoint: GpsPoint; // Full GPS point from library
      }
      ```

    - **Loading reference points:** Create a `ref-point-loader.ts` module with functions:

      ```typescript
      // Load all reference point definitions from scenario
      async function loadAllRefPoints(
        scenarioHandle: FileSystemDirectoryHandle
      ): Promise<RefPointDefinition[]>;

      // Load a specific reference point by ID
      async function loadRefPoint(
        scenarioHandle: FileSystemDirectoryHandle,
        pointId: string
      ): Promise<RefPointDefinition | null>;

      // Save/update a reference point (adds new observation)
      async function saveRefPointObservation(
        scenarioHandle: FileSystemDirectoryHandle,
        pointId: string,
        pointName: string,
        observation: RefPointObservation
      ): Promise<void>;

      // Get list of reference point IDs for autocomplete
      async function listRefPointIds(
        scenarioHandle: FileSystemDirectoryHandle
      ): Promise<string[]>;
      ```

    - **Visualization module:** Create `reference-points.ts` with a `RefPointVisualizer` class:

      ```typescript
      class RefPointVisualizer {
        private scene: THREE.Scene;
        private priorRefMeshes: THREE.Mesh[] = [];
        private currentRefMeshes: THREE.Mesh[] = [];
        private zeroRef: LatLong | null = null;

        setZeroRef(zero: LatLong): void;
        addPriorRefPoint(refPoint: RefPointMark): void; // Green sphere
        addCurrentRefPoint(refPoint: RefPointMark): void; // Red sphere
        clearAll(): void;
      }
      ```

  - _Multi-Session Strategy:_
    - The user must perform multiple recordings (e.g., 3 separate sessions).
    - Each session should start at a different physical location to initialize the AR/GPS alignment differently.
    - In each session, the user visits the _same_ physical reference points and marks them.
  - _Validation Value:_
    - This creates a ground truth dataset where the "correct" alignment is known: The reference points, after the library's alignment processing, must converge to consistent global coordinates across all sessions.
    - Note: Raw GPS readings for the same physical location will naturally vary by several meters due to GPS noise. The validation metric tests whether the library's fused AR+GPS alignment _compensates_ for this noise and produces stable, repeatable global positions.
    - Developers can use these recordings to run integration tests: "Do the 3 recordings converge to the same global coordinate for all reference points?"
    - This metric is crucial for fine-tuning library parameters (e.g., GPS weight vs. AR drift) and ensuring that code changes improve (or at least do not degrade) the alignment consistency.
  - _Automated Parameter Optimization:_
    - Once a library of such integration tests (each with multiple recordings) exists, it enables automated exploration of the library's configuration space.
    - Scripts can run the recordings through the library using randomized or evolutionary parameter sets (e.g., varying GPS weights, decay rates, outlier rejection thresholds).
    - By scoring each parameter set based on how well the reference points align across sessions, the system can automatically converge towards local or global maxima in the solution space, finding the optimal configuration for diverse real-world conditions.

### User Interface

- **View:** Full-screen AR camera feed.
- **Map:** Interactive map icon (bottom right).
  - _Behavior:_ Clicking that button toggles a map in the 3D Three.js space, floating below the user and following their movement.
  - _TODO:_ Research options for rendering map tiles in Three.js 3D space (e.g., `three-geo`, custom tile mesh, or if no viable option exists).
  - _Offline:_ Let the map library handle caching; the core recording logic does not require network.
- **HUD:** Debug text overlay displaying current GPS accuracy and other relevant metrics.
- **New Recording Screen:** Before recording starts, the user:
  - Selects an existing scenario or creates a new one (with a custom name).
  - **IMPORTANT:** Wire the scenario dropdown's `change` event to update the current scenario and trigger loading of prior reference points.
  - Optionally enters notes/metadata (dispatched as an action).
- **Reference Point UI:**
  - Button to mark current location as a reference point
  - When clicked, show a picker with:
    - List of previously used reference point IDs in this scenario (for consistency)
    - Option to create new reference point with custom name
  - Display count of visible reference points: "Prior ref points: 5 | Current: 2"
- **GPS Debug Visualization:**
  - Display 3D markers for each GPS event recorded during the session
  - Two types of markers shown simultaneously:
    1. **Raw GPS markers (Yellow spheres):** Show where the device received each GPS reading, positioned at the raw GPS coordinates (converted to meters from zero reference). These represent the noisy GPS input.
    2. **Fused/Aligned markers (Cyan spheres):** Show the AR odometry position at each GPS event, transformed by the current alignment matrix. These represent where the library thinks the device was based on fused AR+GPS data.
  - **Purpose:** Visual comparison of raw GPS scatter vs. aligned odometry path helps developers:
    - See how well the alignment is working in real-time
    - Identify GPS outliers or alignment issues
    - Understand the relationship between noisy GPS and stable AR tracking
  - **Implementation details:**
    - Markers are 8cm radius spheres (smaller than reference point markers)
    - Raw GPS markers: Yellow (`0xffff00`), added to `scene` root (GPS world space)
    - Fused markers: Cyan (`0x00ffff`), added to `scene` root but positioned using transformed odometry
    - Subscribe to store updates: when a new GPS event is recorded, add both marker types
    - The fused markers update position when alignment matrix changes (recalculate from stored odometry positions)
  - **Visualization module:** Create `src/visualization/gps-event-markers.ts`:

    ```typescript
    class GpsEventVisualizer {
      private rawGpsMarkers: THREE.Mesh[] = [];
      private fusedMarkers: THREE.Mesh[] = [];
      private zeroRef: LatLong | null = null;
      private odometryPositions: [number, number, number][] = [];

      setZeroRef(zero: LatLong): void;
      addGpsEvent(
        gpsPoint: GpsPoint,
        odomPosition: [number, number, number]
      ): void;
      updateAlignment(alignmentMatrix: mat4): void; // Recalculate fused marker positions
      clearAll(): void;
      getCounts(): { raw: number; fused: number };
    }
    ```

### Output & Storage

- **Platform:** Android (Chrome 142+) targeting the File System Access API.
- **Workflow:** User selects a local folder via `showDirectoryPicker()` at startup.
- **Structure:** See "Recording Format & Folder Layout" above.

### Developer Workflow

- **Using Recordings:** Copy scenario folders into `TestData/` and write integration tests in a dedicated test suite that replays the actions.
- **Replay Mode:** The app includes a built-in replay mode for desktop debugging — see the "Replay Mode" section above. When opened in a browser without WebXR, it automatically switches to a 3D replay/debug UX.
- **Trying the revisit correction on a phone (experimental, off by default):** it corrects the drift of the captured frame tiles, the fused GPS markers, the QR debug objects and the reference points when you walk back to a place seen earlier. The worker runs only in the live AR session, so a replay computes no new correction; it re-places the frame tiles and the fused GPS markers from the recorded corrections, unless **Ignore loop closures** is ticked (a replay draws no QR debug objects). The reference points' place is derived from the store and is the same in a replay, apart from one origin reset case (see [Where a reference point is shown](#where-a-reference-point-is-shown)). It needs `gps-plus-slam-js` 1.31.0 or later, which the framework's dependency range requires; with the setting off, no worker is started.
  1. Connect an Android phone with USB debugging on and run `adb reverse tcp:5173 tcp:5173`, so the phone reaches the dev server as `localhost` (a secure context, which WebXR needs).
  2. Run `pnpm run dev` in this folder; it builds the framework and serves on port 5173.
  3. Open `http://localhost:5173` in Chrome on the phone.
  4. In Settings:
     - keep "Capture images during recording" on;
     - set Interval to 1.0s and Resolution to ÷2 (half); a setting saved earlier keeps its old interval and resolution (Reset restores the defaults);
     - keep "Captured camera frames (3D tiles)" on (under "Show during recording"): the tile check below needs them;
     - keep "Sample depth points" on: the worker scales what it recognises with depth, and a capture without depth gives no correction edge;
     - set "Max live tiles" to 0 (unlimited), or tiles older than about 100 s (100 tiles at one a second) are removed before you come back to them;
     - optionally tick "Performance stats (FPS / ms / MB)" under "Show during recording": with the correction on, the panels get a line "revisit: switch G, jump J m", the latest stored correction's number and how far it moved the camera;
     - tick "Correct drift on revisits" and save.
  5. Enter AR and press Start Recording. Captures start only with the recording, and the GPS zero is set at the first GPS fix after it; a correction that arrives before that fix is not stored (the log says so).
  6. Mark a reference point on the first lap, then walk a loop that comes back to its start. Watch what was placed on the first lap: when you come back, the frame tiles, the cyan fused GPS markers and the QR debug cube move back onto their place, and the stats line counts the switch up; with "revisit alignment" on (the default) the reference point's sphere and map dot move with them. Objects placed after the correction's last node stay where they are. A reference point marked before an odometry frame move (a tracking restart, a loop closure, a relocalization or an origin reset; a new revisit segment is not one) stays at the place recorded with it.
  7. After the session, and before the next Enter AR (which starts a new log, or none with the setting off), open the HUD menu (the dots in the status pill) and tap "Copy revisit correction log"; the entry shows once a session wrote a log. The log has one line per check (stage times, lag, counts), switch, reset and skipped capture, and ends with a stats line (posted, throttled, captures with and without depth, skips by reason). The check records are also in the recording's zip as `diagnostics/note` actions of kind `revisit-check`. The session log (Copy log) gets the switch, reset, skip, not stored and stop lines too, not the check lines.
  8. To judge a session from its zip, read its `diagnostics/note` actions:
     - `revisit-config` at the start says whether the worker started (`started`), why not (`reason`) and the tuning it ran with (`tuning`, one JSON string);
     - one `revisit-switch` per correction: `outcome` (`stored`, `not-stored`, `dropped`) and `reason`, `tReceived` (when the page received it) and `tSwitch` (the correction's own switch time; older recordings carry the receive time under `tSwitch`), `jumpM`, `objectsReplaced`, `applyMs` (the dispatch with every store listener it runs, the re-placement among them), and `beforeMaxFrameMs` and `afterMaxFrameMs`, the longest frame in the second before and after it. An `afterMaxFrameMs` well above `beforeMaxFrameMs` can point to a hitch around the switch (any slow frame in that second counts); `afterWindowMs` below 1000 means Stop came first;
     - `revisit-stats` every 60 s and at Stop: the stats line as numbers;
     - one `revisit-reset` per segment reset, when it was counted: `t`, `reason` (`odometry frame moved`, `new recording`, `pose jump`, `pose gap`) and `resets`, the AR session's running count, which `workerResets` in the stats ends on (a reset with no recording running is counted but has no note, so the first note of a later recording can start above 1);
     - each `perf-sample` (every 10 s) adds `revisitSwitches` and `revisitApplyMsMax`, `clockSkewMs` and `fixClockGapMaxMs` (how far the page clock and the GPS fix times stray from the capture clock), and `batteryLevel` and `charging`.

### Tech Stack

- **Core:** WebXR, Three.js.
- **UI Overlay:** Vanilla HTML with Tailwind CSS.

## Project Structure

```
GpsPlusSlamJs_RecorderApp/
├── index.html              # Main HTML with setup modal and HUD overlay
├── package.json            # Dependencies (MUST include gps-plus-slam-app-framework)
├── tsconfig.json           # TypeScript configuration
├── config/
│   ├── vite.config.ts      # Vite dev server config
│   ├── vitest.config.ts    # Vitest test runner config
│   └── eslint.config.mjs   # ESLint configuration
└── src/
    ├── main.ts             # App entry point: builds the store, wires every handler below
    ├── ar/                 # AR wiring ONLY — the session itself lives in the framework
    │                       # ar-session-resources, create-ar-frame-tick, wire-ar-scene
    ├── colmap/             # COLMAP export (conversions, serializers, zip contributor)
    ├── qr/                 # QR recording wiring + depth resolution + debug controller
    ├── recording/          # Session lifecycle: recording-session-handlers (start/stop),
    │                       # system-session-end, build-session-summary, image-quality worker
    ├── ref-points/         # ref-point-handlers — the mark/re-observe flow
    ├── replay/             # replay-mode + replay-handlers (framework replay engine, app UI)
    ├── state/              # recorder-store, recording-counter, recording-options, and the app-only
    │                       # slices: ref-points, routing, scenario
    ├── storage/            # OPFS/File-System-Access persistence: scenario + external file
    │                       # storage, recording discovery/loader/migration, sync-manager,
    │                       # and the ref-point importer/loader/merge/recovery cluster
    ├── ui/                 # HUD (split across hud-*.ts), settings modal, navigation,
    │                       # map-browser, session-summary, ref-point-picker, dialogs
    ├── global.d.ts         # WebXR & File System Access type declarations
    ├── utils/              # ar-session-scope, dom-helpers, sentry
    ├── visualization/      # ref-point-visualizer, frame tiles, occluder sink/worker client
    ├── workers/            # occlusion-mesher.worker.ts
    └── test-utils/         # e2e-hooks, html-fixtures
```

**Key implementation files — in THIS app:**

1. **`src/state/recorder-store.ts`** - Wraps the framework store; does NOT create custom actions
2. **`src/storage/ref-point-loader.ts`** - Load/save reference points from the scenario's `refPoints/` directory
3. **`src/visualization/ref-point-visualizer.ts`** - Visualize ref points as Three.js spheres
4. **`src/storage/recording-discovery.ts`** - Enumerate scenarios + session zips from a picked folder (no DOM)
5. **`src/recording/recording-session-handlers.ts`** - The recording lifecycle: start, stop, teardown, ZIP export
6. **`src/main.ts`** - App entry: builds the store, wires every handler, WebXR detection → replay branch

**Provided by `gps-plus-slam-app-framework`, NOT by this app** — import them,
never re-implement them. Each of these lived in `src/` earlier in the project's
history, which is why older notes and reviews still point at recorder paths:

- **`ar/webxr-session`** - Scene hierarchy (`scene → arWorldGroup → camera`), `applyAlignmentMatrix()`, `getCurrentArPose()`
- **`ar/replay-scene`** - Replay Three.js scene without WebXR, `initReplayScene()`, camera controls
- **`state/replay-engine`** - `createListenerMiddleware`-based timed replay with play/pause/speed
- **`state/gps-event-coordinator`** - GPS arrival handler; constructs the `GpsPoint` objects (was `recording-coordinator.ts`)
- **`visualization/gps-event-markers`** - Visualize raw GPS and fused alignment markers
- **`sensors/gps`** - Geolocation watch (was `src/sensors/gps.ts`)

---

## Common Mistakes to Avoid

### ❌ MISTAKE 1: Creating a Custom Redux Store

**Wrong:**

```typescript
// DO NOT DO THIS
const store = configureStore({
  reducer: {
    recording: recordingReducer, // Custom reducer
    gps: gpsReducer, // Custom reducer
  },
});
```

**Correct:**

```typescript
import { createSlamAppStore } from 'gps-plus-slam-app-framework/state/create-slam-app-store';

const store = createSlamAppStore(/* app slices, persistence, options */);
// See `state/recorder-store.ts` for the recorder's actual wiring
```

**Why:** The library's store contains the alignment algorithm. Custom stores can't replay sessions or compute alignment matrices.

---

### ❌ MISTAKE 2: Recording AR and GPS Separately

**Wrong:**

```typescript
// DO NOT DO THIS - creates unpaired data
function onXRFrame(frame: XRFrame) {
  const pose = frame.getViewerPose(referenceSpace);
  store.dispatch(recordArPose(pose)); // ❌ Wrong
}

function onGPS(position: GeolocationPosition) {
  store.dispatch(recordGpsReading(position)); // ❌ Wrong
}
```

**Correct:**

```typescript
// Store AR pose every frame, but don't dispatch
function onXRFrame(frame: XRFrame) {
  latestArPose = extractPose(frame); // ✅ Just store
}

// On GPS arrival, read current AR pose and dispatch combined action
function onGPS(position: GeolocationPosition) {
  const arPose = getCurrentArPose();
  store.dispatch(
    recordGpsEvent({
      odomPosition: arPose.position,
      odomRotation: arPose.rotation,
      gpsPoint: constructGpsPoint(position, zeroRef),
    })
  ); // ✅ Single combined action
}
```

**Why:** The library needs paired AR+GPS data at the same timestamp. Separate actions create timing issues and make replay non-deterministic.

---

### ❌ MISTAKE 3: Wrong Scene Hierarchy

**Wrong:**

```typescript
// DO NOT DO THIS
scene.add(camera); // ❌ Camera directly in scene
applyAlignmentMatrix(camera.matrix); // ❌ Can't read raw AR pose anymore
```

**Correct:**

```typescript
// ✅ Correct hierarchy
const arWorldGroup = new THREE.Group();
scene.add(arWorldGroup);
arWorldGroup.add(camera); // Camera inside AR group

// Apply alignment to group, not camera
applyAlignmentMatrix(arWorldGroup.matrix);

// Can still read raw AR pose from camera.matrix (local to arWorldGroup)
```

**Why:** The alignment matrix transforms the entire AR coordinate frame. If applied to the camera directly, you lose access to the raw AR pose needed for recording.

---

### ❌ MISTAKE 4: Missing GpsPoint Required Fields

**Wrong:**

```typescript
// DO NOT DO THIS - missing required computed fields
const gpsPoint = {
  latitude: pos.coords.latitude,
  longitude: pos.coords.longitude,
  accuracy: pos.coords.accuracy,
  timestamp: pos.timestamp,
}; // ❌ Missing: id, zeroRef, coordinates, weight
```

**Correct:**

```typescript
import { calcRelativeCoordsInMeters } from 'gps-plus-slam-app-framework/core';

const coords = calcRelativeCoordsInMeters(
  { lat: pos.coords.latitude, lon: pos.coords.longitude },
  zeroRef
);

const gpsPoint: GpsPoint = {
  id: `gps-${Date.now()}`, // ✅ Unique identifier
  zeroRef, // ✅ GPS origin reference
  latitude: pos.coords.latitude,
  longitude: pos.coords.longitude,
  altitude: pos.coords.altitude ?? undefined,
  latLongAccuracy: pos.coords.accuracy,
  coordinates: [coords.x, coords.y, coords.z], // ✅ Meters from zero
  weight: 1 / Math.max(pos.coords.accuracy, 1), // ✅ Higher accuracy = higher weight
  timestamp: pos.timestamp,
  deviceRotation: eulerToQuaternion(alpha, beta, gamma), // ✅ Device orientation for tracking restart detection
};
```

**Why:** The library's alignment algorithm requires `coordinates` (position in meters) and `weight` (for the weighted alignment). Missing these fields breaks the algorithm.

---

### ❌ MISTAKE 5: Not Applying the Alignment Matrix

**Wrong:**

```typescript
// DO NOT DO THIS - alignment matrix computed but never used
const store = createGpsSlamStore();
// No subscription to state.gpsData.gpsEvents.alignmentMatrix
// Reference points won't align with real world
```

**Correct:**

```typescript
store.subscribe(() => {
  const state = store.getState();
  if (state.gpsData?.gpsEvents?.alignmentMatrix) {
    applyAlignmentMatrix(state.gpsData.gpsEvents.alignmentMatrix);
  }
});
```

**Why:** Without applying the alignment matrix, the AR world and GPS world remain misaligned. Reference points from prior sessions won't appear in the correct physical locations.

---

### ❌ MISTAKE 6: Reference Points in Wrong Coordinate Space

**Wrong:**

```typescript
// DO NOT DO THIS - ref points in AR space won't stay in place
arWorldGroup.add(refPointSphere); // ❌ Wrong parent
```

**Correct:**

```typescript
// ✅ Ref points in GPS world space
scene.add(refPointSphere); // GPS-anchored, not AR-anchored
```

**Why:** Reference points are GPS locations that should remain fixed in the world. If added to `arWorldGroup`, they'll move when the alignment matrix changes. Where a live mark is shown is derived from the store instead (see [Where a reference point is shown](#where-a-reference-point-is-shown)).

---

### ❌ MISTAKE 7: Not Loading Prior Reference Points

**Wrong:**

```typescript
// DO NOT DO THIS - only shows current session ref points
function onMarkRefPoint(id: string) {
  store.dispatch(markRefPoint({ id, ... }));
  visualizeRefPoint({ id, ... });  // Only current session
}
// Never loads prior sessions - user can't see alignment quality
```

**Correct:**

```typescript
async function startRecording(scenarioName: string) {
  // ✅ Load ALL ref points from scenario's refPoints/ directory
  const refPointDefs = await loadAllRefPoints(scenarioHandle);
  refPointDefs.forEach(def => {
    // Show all observations from all sessions as green spheres
    def.observations.forEach(obs => {
      visualizer.addPriorRefPoint({
        id: def.id,
        ...obs
      });
    });
  });  // Green spheres
}

function onMarkRefPoint(id: string) {
  store.dispatch(markRefPoint({ id, ... }));
  visualizer.addCurrentRefPoint({ id, ... });  // Red sphere
}
```

**Why:** The core value of the app is showing alignment quality by displaying where prior sessions marked the same reference points. Without this, users can't verify alignment.

---

### ❌ MISTAKE 8: Using Identity Quaternion for Device Orientation

**Wrong:**

```typescript
// DO NOT DO THIS - placeholder breaks tracking restart detection
const deviceRotation = [0, 0, 0, 1]; // ❌ Identity quaternion
```

**Correct:**

```typescript
const deviceRotation = eulerToQuaternion(
  deviceOrientation.alpha,
  deviceOrientation.beta,
  deviceOrientation.gamma
); // ✅ Proper conversion
```

**Why:** The library uses device orientation to detect when AR tracking has restarted (different orientation = different session). Identity quaternion breaks this.

---

## Implementation Checklist

> ⚠️ **HISTORICAL BOOTSTRAP RECORD — do not follow these paths today.** This
> checklist records how the app was originally stood up, and its file paths and
> dependency block are the pre-framework layout. Since then the framework was
> extracted, so several files it tells you to create now live in
> `gps-plus-slam-app-framework` (`ar/webxr-session`, `ar/replay-scene`,
> `state/replay-engine`, `state/gps-event-coordinator` — formerly
> `recording-coordinator.ts` — `visualization/gps-event-markers`, `sensors/gps`)
> and two were renamed in place (`state/store.ts` → `state/recorder-store.ts`,
> `visualization/reference-points.ts` → `visualization/ref-point-visualizer.ts`).
> **The recorder also takes no direct `gps-plus-slam-js` dependency any more** —
> core symbols come through the framework's curated re-export surface (see
> `state/recorder-store.ts`), so the dependency block below no longer matches
> `package.json`.
>
> **For the current layout use "Project Structure" and "Key implementation
> files" above**, which are verified against the tree. Kept because the
> rationale in each step — why the store is wrapped, why the scene hierarchy is
> shaped as it is — is still the reason the code looks the way it does.

### Phase 1: Library Integration

- [ ] **Add library dependency** to `package.json`:

  ```json
  "dependencies": {
    "gps-plus-slam-js": "file:../GpsPlusSlamJs",
    "@reduxjs/toolkit": "^2.9.2",
    "gl-matrix": "3.4.4",
    "three": "^0.170.0"
  }
  ```

- [ ] **Import library exports** in `src/state/store.ts`:

  ```typescript
  import {
    createGpsSlamStore,
    setZeroPos,
    recordGpsEvent,
    odometryTrackingRestarted,
    type RecordGpsEventPayload,
    type GpsPoint,
    type LatLong,
    calcRelativeCoordsInMeters,
  } from 'gps-plus-slam-js';
  ```

- [ ] **Wrap library store** (don't create custom reducers for GPS/AR data):

  ```typescript
  export const store = createGpsSlamStore();
  // Add persistence middleware here
  ```

- [ ] **Use library types** - No custom `ArPose` or `GpsReading` interfaces

### Phase 2: Scene Hierarchy

- [ ] **Create proper Three.js hierarchy** in `src/ar/webxr-session.ts`:

  ```typescript
  const scene = new THREE.Scene();
  const arWorldGroup = new THREE.Group();
  arWorldGroup.name = 'ar-world';
  scene.add(arWorldGroup);
  const camera = new THREE.PerspectiveCamera(...);
  arWorldGroup.add(camera);
  ```

- [ ] **Implement `applyAlignmentMatrix()`** function:

  ```typescript
  export function applyAlignmentMatrix(matrix: mat4): void {
    const threeMatrix = new THREE.Matrix4().fromArray(matrix);
    arWorldGroup.matrix.copy(threeMatrix);
    arWorldGroup.matrixAutoUpdate = false;
    arWorldGroup.updateMatrixWorld(true);
  }
  ```

- [ ] **Export `getCurrentArPose()`** to read raw AR pose:
  ```typescript
  export function getCurrentArPose() {
    return latestArPose;
  }
  ```

### Phase 3: GPS-Triggered Recording

- [ ] **Store AR pose every frame** (don't dispatch action):

  ```typescript
  function onXRFrame(frame: XRFrame) {
    const pose = frame.getViewerPose(referenceSpace);
    if (pose) latestArPose = extractPose(pose);
  }
  ```

- [ ] **GPS handler dispatches single combined action** in `src/sensors/gps.ts`:

  ```typescript
  function onGPS(position: GeolocationPosition) {
    const arPose = getCurrentArPose();
    if (!arPose) return;

    // Set zero ref on first GPS
    if (!store.getState().gpsData?.zero) {
      store.dispatch(
        setZeroPos({
          lat: position.coords.latitude,
          lon: position.coords.longitude,
        })
      );
    }

    const zeroRef = store.getState().gpsData!.zero;
    const gpsPoint = constructGpsPoint(position, zeroRef);

    store.dispatch(
      recordGpsEvent({
        odomPosition: arPose.position,
        odomRotation: arPose.rotation,
        gpsPoint,
      })
    );
  }
  ```

- [ ] **Implement `constructGpsPoint()`** with all required fields:

  ```typescript
  function constructGpsPoint(pos: GeolocationPosition, zeroRef: LatLong): GpsPoint {
    const coords = calcRelativeCoordsInMeters(
      { lat: pos.coords.latitude, lon: pos.coords.longitude },
      zeroRef
    );
    return {
      id: `gps-${Date.now()}`,
      zeroRef,
      latitude: pos.coords.latitude,
      longitude: pos.coords.longitude,
      altitude: pos.coords.altitude ?? undefined,
      latLongAccuracy: pos.coords.accuracy,
      coordinates: [coords.x, coords.y, coords.z],
      weight: 1 / Math.max(pos.coords.accuracy, 1),
      timestamp: pos.timestamp,
      deviceRotation: deviceOrientation ? eulerToQuaternion(...) : undefined
    };
  }
  ```

- [ ] **Implement `eulerToQuaternion()`** in `src/state/recording-coordinator.ts` using gl-matrix

### Phase 4: Alignment Matrix Subscription

- [ ] **Subscribe to store updates** in `src/main.ts`:

  ```typescript
  let unsubscribe: (() => void) | null = null;

  function handleStartRecording() {
    // ... existing code ...

    unsubscribe = store.subscribe(() => {
      const state = store.getState();
      if (state.gpsData?.gpsEvents?.alignmentMatrix) {
        applyAlignmentMatrix(state.gpsData.gpsEvents.alignmentMatrix);
      }
    });
  }

  function handleStopRecording() {
    if (unsubscribe) {
      unsubscribe();
      unsubscribe = null;
    }
  }
  ```

### Phase 5: Reference Point Visualization

- [ ] **Create reference point loader module** `src/storage/ref-point-loader.ts`:
  - `loadAllRefPoints(scenarioHandle)` - Load all `*.json` from `refPoints/` directory
  - `loadRefPoint(scenarioHandle, pointId)` - Load specific reference point
  - `saveRefPointObservation(scenarioHandle, pointId, pointName, observation)` - Save new observation to point's JSON file
  - `listRefPointIds(scenarioHandle)` - Get list of existing reference point IDs for autocomplete

- [ ] **Create visualizer module** `src/visualization/reference-points.ts`:
  - `RefPointVisualizer` class
  - `setZeroRef(zero)`, `addPriorRefPoint(ref)`, `addCurrentRefPoint(ref)`
  - Create Three.js spheres, add to `scene` (not `arWorldGroup`)

- [ ] **Load prior ref points on session start** in `src/main.ts`:

  ```typescript
  async function handleStartRecording() {
    // ... after zero ref is set (wait ~2 seconds) ...
    const refPointDefs = await loadAllRefPoints(scenarioHandle);
    refPointDefs.forEach((def) => {
      def.observations.forEach((obs) => {
        refPointVisualizer.addPriorRefPoint({ id: def.id, ...obs });
      });
    });
  }
  ```

- [ ] **Save reference point when marked** in `src/main.ts`:

  ```typescript
  async function handleMarkRefPoint(pointId: string) {
    const arPose = getCurrentArPose();
    const gpsPoint = getCurrentGpsPoint();

    // Dispatch action for replay
    store.dispatch(add2dImage({ imageFile: `ref-point:${pointId}`, ... }));

    // Save to scenario's refPoints folder for cross-session persistence
    await saveRefPointObservation(scenarioHandle, pointId, pointId, {
      sessionId: currentSessionId,
      timestamp: Date.now(),
      arPose,
      gpsPoint
    });

    // Visualize immediately
    refPointVisualizer.addCurrentRefPoint({ id: pointId, arPose, gpsPoint });
  }
  ```

- [ ] **Wire scenario selector** in `src/ui/hud.ts`:
  ```typescript
  scenarioSelect.addEventListener('change', () => {
    const selectedScenario = scenarioSelect.value;
    if (selectedScenario !== '**new**') {
      callbacks.onScenarioChange(selectedScenario);
    }
  });
  ```

### Phase 6: Testing

- [ ] **Unit tests** for all new modules (ref-point-loader, reference-points, store)
- [ ] **Verify alignment matrix applied** - Log camera world position, verify it changes after GPS events
- [ ] **Verify ref point loading** - Check prior ref points appear as green spheres from `refPoints/` JSON files
- [ ] **Verify ref point saving** - Mark a ref point, check `/<ScenarioName>/refPoints/<pointId>.json` was created/updated
- [ ] **Verify GPS event structure** - Inspect saved `actions.jsonl`, confirm `recordGpsEvent` has all fields

### Phase 7: Replay Mode

The implementation covers: WebXR detection → REPLAY_SETUP, session browser UI, replay scene, replay engine, store wiring, and unit tests.

---

## Getting Started

### Prerequisites

- Node.js 22.14+ (24 LTS recommended); pnpm 11 via `corepack enable`
- Android device with Chrome 142+ (for File System Access API)
- WebXR-capable browser

### Development

```bash
cd GpsPlusSlamJs_RecorderApp

# Install dependencies
npm install

# Start dev server (accessible on local network for phone testing)
npm run dev

# Run tests
npm test

# Run all tests including E2E
npm run test:all
```

## Testing Strategy

The app has a layered testing approach that maximizes coverage for code that can be tested automatically, while acknowledging that WebXR and device APIs require manual testing on real hardware.

### What IS Tested Automatically

| Layer                 | Test Type        | What's Covered                                               |
| --------------------- | ---------------- | ------------------------------------------------------------ |
| **Redux Store**       | Unit (Vitest)    | Action creators, reducers, state transitions                 |
| **Action Schema**     | Unit (Vitest)    | Recorded action structure matches expected format for replay |
| **Utility Functions** | Unit (Vitest)    | Timestamp formatting, filename generation                    |
| **UI Rendering**      | E2E (Playwright) | Page loads without errors, modal appears, buttons exist      |
| **Form Logic**        | E2E (Playwright) | UI elements are present and have correct initial states      |

### What Requires Manual Testing on Android

- WebXR AR session initialization and tracking
- File System Access API (`showDirectoryPicker`)
- Geolocation and compass APIs
- Three.js rendering in AR context
- Actual recording workflow end-to-end

### Running Tests

```bash
# Full test suite (format, lint, code analysis, typecheck, unit tests, E2E)
npm test

# Individual checks
npm run format           # Prettier formatting check
npm run lint             # ESLint
npm run check:all        # Code analysis (duplicates, cycles, boundaries)
npm run typecheck        # TypeScript compilation
npm run typecheck:tests  # TypeScript compilation for test files
npm run test:unit        # Unit tests only (fast, no browser)
npm run test:e2e         # E2E smoke tests (Playwright, launches browser)
npm run test:e2e:ui      # Interactive E2E debugging

# Verbose unit tests (show all console.log/error output from tests)
npm run test:unit -- --silent=false
```

### Code Analysis

The project includes several static analysis tools matching the library's quality gates:

| Tool                   | Command                    | Purpose                                       |
| ---------------------- | -------------------------- | --------------------------------------------- |
| **jscpd**              | `npm run check:dup`        | Detect copy-paste code (>20 tokens, >2 lines) |
| **dpdm**               | `npm run check:cycles`     | Detect circular dependencies                  |
| **dependency-cruiser** | `npm run check:boundaries` | Enforce module boundaries (e.g., storage↛ui)  |

### Testing on Android

1. Connect your Android phone via USB with USB debugging enabled.
2. Open `chrome://inspect` in Chrome on your computer.
3. Forward port 5173 to your phone.
4. Navigate to `http://localhost:5173` on your phone's Chrome.
5. Alternatively, use `ngrok` or similar to expose the dev server with HTTPS (required for WebXR in production).

## License

This app is licensed under **Apache 2.0** — see [LICENSE](LICENSE).

> **Note:** This app depends on `gps-plus-slam-js`, which is a **closed-source, proprietary** library distributed via [npm](https://www.npmjs.com/package/gps-plus-slam-js) under a separate license. A free community license key is included so you can start building right away — no signup or API key required. See the core library's EULA for the full terms.

## Related Projects

- **gps-plus-slam-js** ([npm](https://www.npmjs.com/package/gps-plus-slam-js)) — The core TypeScript library (closed-source) this recorder feeds data into.
- **GpsPlusSlamJs_AppFramework** (`../GpsPlusSlamJs_AppFramework/`) — Reusable AR+GPS framework layer (open-source, Apache 2.0).
- **Replay Mode** — Built into this app. When opened on a desktop browser (no WebXR), the app automatically switches to a 3D replay/debug UX. See the "Replay Mode" section above.
