# GPS+SLAM App Framework

[![npm version](https://img.shields.io/npm/v/gps-plus-slam-app-framework.svg)](https://www.npmjs.com/package/gps-plus-slam-app-framework)
[![npm downloads](https://img.shields.io/npm/dm/gps-plus-slam-app-framework.svg)](https://www.npmjs.com/package/gps-plus-slam-app-framework)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](https://github.com/cs-util-com/location-based-webxr/blob/main/LICENSE)
[![Node](https://img.shields.io/node/v/gps-plus-slam-app-framework.svg)](https://nodejs.org/)

**Stable outdoor AR in the browser: no native app, no VPS, and no server for positioning. The fusion runs on the phone.**

The framework combines Three.js, GPS and WebXR so that 3D content stays pinned to real-world coordinates as the user walks. It contains:

- A **WebXR + Three.js scene** with image and depth capture, replay rendering, and tracking-state monitoring.
- **GPS, orientation, and permission wiring** ready to plug into the store.
- **QR detection and pose solving** (planar PnP in plain JavaScript) that can feed a code at a surveyed spot into the fusion as a position observation.
- **OPFS + ZIP record and replay** with a `StorageBackend` interface you can swap.
- A **composable Redux store factory** (`createSlamAppStore`) that combines the core library's reducers with your own slices.

The GPS-to-AR alignment itself comes from the closed-source npm package [gps-plus-slam-js](https://www.npmjs.com/package/gps-plus-slam-js), which is installed with the framework.

AR runs on Android phones in Chrome with ARCore; iOS Safari has no WebXR AR.

<p align="center">
  <a href="https://gps.csutil.com"><strong>Live Demos & Examples</strong></a>
</p>

## What You Can Build With It

- **Outdoor AR navigation**: arrows and waypoints anchored to real-world GPS coordinates.
- **GPS-anchored 3D content**: persistent 3D objects at a latitude and longitude that stay put as the user walks.
- **AR tour guides and museum trails**: content keyed to location, shown when the user is nearby.
- **Location-based games**: geocaching, scavenger hunts, AR games tied to physical places (networking between players is up to your app).
- **Field-data capture tools**: synchronized GPS, AR poses, camera frames, and depth, recorded as reusable datasets for 3D reconstruction (COLMAP / Gaussian splatting), alignment-quality evaluation, desktop replay, geo-anchored site documentation, and ML training.
  - The recorded zips can be opened directly in third-party reconstruction tools such as [colmapview.github.io](https://colmapview.github.io/) or [LichtFeld-Studio](https://github.com/MrNeRF/LichtFeld-Studio).

## Installation

```bash
pnpm add gps-plus-slam-app-framework
```

### Peer Dependencies

Required (install in your app):

- `three` (>= 0.170.0)
- `@zip.js/zip.js` (>= 2.7.0)
- `h3-js` (>= 4.0.0)

Optional:

- `leaflet` (>= 1.9.0): only needed if you use `LeafletMapOverlay`
- `@sentry/browser` (>= 10.0.0): only needed if you wire Sentry error reporting
- `fast-check` (>= 4.9.0) and `vitest` (>= 5.0.0): only needed if your tests import the `test-utils/*` helpers (`tour-arbitraries` uses fast-check, `browser-mocks` uses vitest)

### Runtime Dependencies

These are installed automatically:

- `@reduxjs/toolkit`
- `redux`
- `gl-matrix`
- `gps-plus-slam-js`: the alignment core. Prefer reaching its symbols through the framework's [`core`](#core-curated-re-exports-of-the-alignment-core) subpath instead of adding a second direct dependency.

## Quick Start

```typescript
import {
  createSlamAppStore,
  recordGpsEvent,
} from 'gps-plus-slam-app-framework/state';
import { initAR } from 'gps-plus-slam-app-framework/ar';
import { startGpsWatch } from 'gps-plus-slam-app-framework/sensors';
import { NullStorageBackend } from 'gps-plus-slam-app-framework/storage';

// 1. Compose the store. NullStorageBackend keeps everything in memory; swap
//    to OpfsStorageBackend when you want durable recording.
const store = createSlamAppStore({
  storageBackend: new NullStorageBackend(),
});

// 2. Start the WebXR AR session.
await initAR(document.getElementById('app')!);

// 3. Wire GPS into the store.
startGpsWatch(
  (pos) => {
    store.dispatch(recordGpsEvent({/* build the payload from `pos` */}));
  },
  (err) => {
    console.error('GPS error', err);
  }
);
```

From here:

- Copy a runnable app: see [Examples & Demos](#examples--demos).
- Place your own objects: see [Scene-Graph Convention](#scene-graph-convention).
- Put your HUD inside the element you pass to `initAR`, or it disappears in AR: see [DOM-Overlay / HUD stacking convention](#dom-overlay--hud-stacking-convention).

### Import Paths

- **Prefer subpath imports**: `gps-plus-slam-app-framework/ar`, `…/ar/qr`, `…/core`, `…/state`, `…/sensors`, `…/storage`, `…/osm-bridge`, `…/geo`, `…/visualization`, `…/utils`, `…/types`, `…/licensing`, `…/weather`. The root barrel re-exports conflict-free names for convenience.
- **Deep imports are low-level.** The wildcard subpaths (`…/<area>/*`) also reach single built files below a barrel, for example `…/visualization/atmosphere/cloud-layer` or `…/utils/frame-run`.
  - They exist so a typed app can compose a part (the sky, a frame recorder) from its pieces. The [CHANGELOG](https://github.com/cs-util-com/location-based-webxr/blob/main/GpsPlusSlamJs_AppFramework/CHANGELOG.md) names each one that a consumer is meant to use.
  - They are not covered by semver and may change or move in a minor release. Pin the exact framework version when you depend on one.

## Examples & Demos

All of these are deployed at **<https://gps.csutil.com>**; open them on a WebXR-capable phone. Three apps build on each other, from the smallest to the full one:

- [`GpsPlusSlamJs_MinimalExample`](https://github.com/cs-util-com/location-based-webxr/tree/main/GpsPlusSlamJs_MinimalExample) ([live](https://gps.csutil.com/minimal/)): the smallest possible consumer and the starting template. A small GPS + AR hit-test demo (Enable GPS AR button, reticle, tap to place) that contrasts an uncompensated floater cube with a drift-corrected `createGpsAnchor` marker.
- [`GpsPlusSlamJs_AnchorStarter`](https://github.com/cs-util-com/location-based-webxr/tree/main/GpsPlusSlamJs_AnchorStarter) ([live](https://gps.csutil.com/starter/)): GPS-anchored placement with URL-based persistence (`?show=`), so an anchor survives a reload and can be shared across devices.
- [`GpsPlusSlamJs_RecorderApp`](https://github.com/cs-util-com/location-based-webxr/tree/main/GpsPlusSlamJs_RecorderApp) ([live](https://gps.csutil.com/recorder/)): the full-featured reference app. It captures AR sessions on a phone, exports each session as a self-contained ZIP, replays it on a desktop with full 3D scene reconstruction, and helps to debug alignment quality.

Focused demos of individual framework capabilities:

- [`GpsPlusSlamJs_QrTrackingDemo`](https://github.com/cs-util-com/location-based-webxr/tree/main/GpsPlusSlamJs_QrTrackingDemo) ([live](https://gps.csutil.com/qr-demo/)): [`ar/qr`](#arqr-qr-detection-pose--geo-voting) end to end. It detects any printed QR, measures its physical size from the depth map, and glues a pose overlay to it.
- [`GpsPlusSlamJs_PhysicsDemo`](https://github.com/cs-util-com/location-based-webxr/tree/main/GpsPlusSlamJs_PhysicsDemo) ([live](https://gps.csutil.com/physics/)): physics balls bounce off the reconstructed occupancy mesh of a real space, live in AR or against a replayed recording on the desktop.
- [`GpsPlusSlamJs_WayfindingHudDemo`](https://github.com/cs-util-com/location-based-webxr/tree/main/GpsPlusSlamJs_WayfindingHudDemo) ([live](https://gps.csutil.com/wayfinding/)): the wayfinding HUD with edge arrows for off-screen targets, on-screen rings, live distance labels, and the anti-flicker hysteresis deadband. Runs in AR on a phone or as a WASD walk simulator on the desktop.
- [Splat Maker](https://github.com/cs-util-com/location-based-webxr/tree/main/GpsPlusSlamJs_TourViewer) ([live](https://gps.csutil.com/splat/)): turns a walk recorded with the recorder into a Gaussian splat in the browser and shows it while it gets sharper. The photos stay on the device. It needs WebGPU and about 12 minutes on a new phone, saves a zip and exports SPZ or PLY.

[`GpsPlusSlamJs_ExampleRecordings`](https://github.com/cs-util-com/location-based-webxr/tree/main/GpsPlusSlamJs_ExampleRecordings) holds real-world session ZIPs you can load into the recorder or the physics demo without going outside first.

## Why use GPS+SLAM? (Visual Stability Beyond Raw GPS)

Raw GPS gets a user near a place, but it jitters by meters, and altitude is usually the hardest channel to trust. Most location-based AR apps work around that with broad proximity zones, floating beacons, or oversized highlights. Those remain a good way to let users enter an experience from any direction, but they rule out content that sits exactly on a path, a wall, or a specific spot on the ground. GPS+SLAM fuses GPS with the device's AR odometry to make such content possible: route-following cues, authored POI objects, and precise areas of interest.

### Which layer does what

A common assumption is that markerless WebXR drifts badly or makes content "jump" in large, visually uniform outdoor spaces (open parks, grass fields), because classic visual SLAM leans on camera feature points that are sparse there. Two layers share the work:

- **The WebXR runtime (ARCore on Android) does the visual-inertial tracking.** It fuses the camera with the IMU into local 6-DoF odometry, which stays usable through short stretches of sparse visual features. This framework **consumes** that odometry and does not re-implement it.
- **This framework adds the GPS-to-AR alignment.** `gps-plus-slam-js` continuously aligns the local AR odometry with GPS and refines the fit **live as the user moves**, so placed content does not teleport on every GPS update.

### What accuracy to expect

- **Global placement is as accurate as GPS.**
- **Local placement can reach sub-meter consistency after some walking.** Walking gives the solver a baseline, because only some alignments make the shape of the GPS track agree with the shape of the odometry track. Without movement the estimate has no evidence, so the first moments of a session are its weakest.
- **Stability is not guaranteed.** It depends on the device, the environment and how clean the GPS track is. In our own outdoor tests it consistently held up well enough for content that needs to sit on a specific spot.
- **Convergence takes minutes.** The only measurement this project has (51 recordings) puts the median at around two minutes to come within a metre of the estimate's own final answer, with about 7 m still remaining at about twenty seconds. Rules of thumb that circulate measure "visible drift vs raw GPS", which is a different quantity, so do not compare them with these numbers.
- **For accuracy before the user has walked**, anchor the content to a printed QR code at a surveyed spot: see [Zero-Install Onboarding](#zero-install-onboarding).

To judge whether this is stable enough for your use case, open one of the [live demos](https://gps.csutil.com) on your own phone, step outside, drop an object, and walk around it.

### What that buys you

- **No dependency on a VPS:** cloud visual-positioning systems can work well, but they usually require network access and a provider-maintained scan of the place where the user stands. GPS+SLAM localizes from the device's own GPS, camera tracking, motion, and orientation sensors, so the same approach works in rural areas, woods, mountains, and private sites that no provider has scanned.
- **Heading does not depend only on the compass:** phone compass data can be noisy, biased, or wrong enough to rotate a naive AR overlay in the wrong direction. GPS+SLAM can infer the world heading from how the user moves through space, so after a few meters of walking the overlay no longer has to trust the device-orientation readings.
- **Session-local objects stay fixed:** objects created directly in the AR scene keep their 3D position for the current session, independent of later GPS alignment updates. This suits content the user creates live, such as a 3D trail of the path they walked, temporary markers, or objects they place by hand.
- **Anchored objects can be shared:** an object tied to a GPS coordinate can be replayed, persisted, or shown to other users. `createGpsAnchor` keeps it at its GPS target and hides the corrections.

How to place either kind of object is described under [Scene-Graph Convention](#scene-graph-convention).

## Zero-Install Onboarding

Everything runs in the mobile browser, so end users open a link and are in AR within seconds. There is no native build per platform to ship, no store review to wait on, and nothing to download. You can iterate on the live URL while users keep using the same link.

The shortest path in is a single QR code: the user points their phone's camera at it and the AR scene opens **directly in the browser**. There are two ways to ground the content, and you can pick per experience:

- **Use the QR code as a surveyed reference point.** This needs a code at a known, surveyed spot.
  - The framework detects it in the camera feed ([`ar/qr`](#arqr-qr-detection-pose--geo-voting)), solves its pose, and feeds each detection as a position observation into the **same** fusion pipeline as the phone's own GPS.
  - A few detections in a row already correct the GPS-to-AR alignment, which can get as accurate as the survey of the code, not better. The fusion then continues with the ordinary GPS readings as the user walks, so the content also holds when people roam away from the code.
- **Let GPS+SLAM do the grounding.** Use this when the code only opens the experience and carries no reliable real-world pose, for example on flyers the user carries around, or when you want to save the battery that continuous QR detection costs. The alignment then improves as the user walks (see [What accuracy to expect](#what-accuracy-to-expect)).

## Architecture

```
┌──────────────────────────────────────────────────┐
│  Your App                                        │
│  (UI, screen flow, app-specific reducers)        │
├──────────────────────────────────────────────────┤
│  gps-plus-slam-app-framework  ← this package     │
│  (WebXR, Three.js, sensors, storage, replay,     │
│   composable store factory)                      │
├──────────────────────────────────────────────────┤
│  gps-plus-slam-js  (core algorithms)             │
│  (GPS/AR alignment, outlier rejection, GPS math) │
└──────────────────────────────────────────────────┘
```

Your app imports from the framework and the core library. The framework never imports from your app, and the core library never imports from the framework.

### Design Principles

1. **No global app state.** Stores, backends, controllers and visualizers are created explicitly and passed in. The exception is the WebXR session: there is one at a time, reached through functions such as `getScene()`.
2. **Store is the integration point.** Modules communicate through Redux state.
3. **Modules are optional.** You can use `initAR` without `LeafletMapOverlay`, for example.
4. **Swappable implementations.** The `StorageBackend` interface lets you replace OPFS with IndexedDB or anything else.

## Composing With Your Own Slices

Your app plugs its own reducers, middleware, and storage backend into `createSlamAppStore` without forking the factory:

```typescript
import { createSlamAppStore } from 'gps-plus-slam-app-framework/state';
import { OpfsStorageBackend } from 'gps-plus-slam-app-framework/storage';
import { myUiReducer } from './state/ui-slice';
import { myAnalyticsMiddleware } from './state/analytics-middleware';

const store = createSlamAppStore({
  storageBackend: new OpfsStorageBackend(),
  extraReducers: { ui: myUiReducer },
  extraMiddleware: [myAnalyticsMiddleware],
  onWriteFailure: (err) => myErrorReporter(err),
  enableDevChecks: import.meta.env.DEV,
});
```

- `storageBackend`: **Required.** Bridge from Redux actions to durable storage. Use `NullStorageBackend` for tests and replay, `OpfsStorageBackend` for browser recording.
- `extraReducers`: Your reducers, added alongside the framework's built-ins (`gpsData`, `gpsElements`, `arElements`, `recording`, `tracking`, `trackingQuality`, `arSpaceCorrection`, `odometryFrame`). Reusing one of these keys, or the reserved key `diagnostics`, throws.
- `extraMiddleware`: Your middlewares, appended after RTK's defaults and the persistence middleware.
- `onWriteFailure`: Invoked when the persistence middleware fails to durably write an action.
- `enableDevChecks`: Toggle RTK's expensive dev-only Serializable / Immutable checks. Default `true`; set `false` for high-throughput replay.
- `keepOnReset`: Slice keys that survive `resetSlamAppState()`. Every other slice goes back to its initial state, as in a new store; `gpsData` cannot be kept. Use it to record several sessions on one store.
- `readCompassOptions`: A getter for the compass opt-ins (`SlamAppCompassOptions`), read each time they are applied, so a settings change reaches the next session of the same store. Given, it replaces the fixed compass fields.
- `licenseKey`: Optional. Only needed if you have your own key.

The [`create-slam-app-store` reference](https://github.com/cs-util-com/location-based-webxr/blob/main/GpsPlusSlamJs_AppFramework/src/state/create-slam-app-store.ts.md) covers the remaining options, for example `persistedExtraPrefixes`, which records the actions of your own slices.

## Scene-Graph Convention

The **scene root is GPS-aligned NUE space** (north, up, east, in meters):

```
scene                             ← GPS-aligned (NUE) space, the scene root
├── arWorldGroup                  ← carries the alignment matrix (AR → GPS)
│   ├── camera                    ← WebXR XRViewerPose (raw AR pose)
│   └── ar-content                ← anything fixed in AR space
│                                   (planes, point clouds, hit-test reticles, …)
└── ..objects with gps coords..   ← anything anchored to GPS coordinates
                                    (waypoints, POIs, navigation arrows, …)
```

### Applying the alignment

Call [`enableArWorldGroupAlignment({ store, arWorldGroup })`](https://github.com/cs-util-com/location-based-webxr/blob/main/GpsPlusSlamJs_AppFramework/src/visualization/ar-world-group-alignment.ts.md) once after AR starts.

- Each frame it reads the store's alignment matrix and writes the newest value to `arWorldGroup.matrix`.
- This **GPS-registers the view**: the camera and every object under `arWorldGroup` (including GPS anchors) shift together in one frame, for large and small changes alike. Anchors therefore stay stable in the AR overlay and only ever correct a small residual. Objects parented directly to `scene` do not move.
- Without the call the camera stays pure-VIO, and each anchor has to absorb the full alignment delta on every re-registration.
- The framework does not smooth the alignment. An app that wants smoothing adds it above this layer, as the recorder does with its own lerper.

### Four options for placing your own `Object3D`

1. **Add it to `scene`** with NUE-meter coordinates from `calcRelativeCoordsInMeters(zeroRef, …)` (importable from `gps-plus-slam-app-framework/core`).
   - The object's world pose stays at the correct latitude, longitude and altitude. Every alignment correction moves the camera relative to `scene`, though, so in the user's AR view the object visually "floats".
   - Cheap and correct, but ugly during corrections: fine for small markers (e.g. ref-point spheres), not great for richer GPS-anchored content. For bulk markers the RecorderApp ships a pure-function `syncGpsAnchoredMeshes` reconciler.
2. **Add it to `arWorldGroup`** with a fixed local transform.
   - The object is frozen relative to AR-tracked content and stays visually fixed for this session. This suits user-created local content such as a walked path, a temporary marker, a hit-test reticle, or a hand-placed object.
   - Its GPS pose drifts every time the alignment is corrected, so this is not enough when the object must be replayed or shared by GPS coordinate.
3. **Use `createGpsAnchor`** for a single visible object, route cue, or POI that should stay visually stable at a GPS target.
   - **Parent:** the anchor owns one `Object3D` **inside `arWorldGroup`**. The factory throws if `object3D` is not a descendant of the `arWorldGroup` you pass, because an anchor under the scene root defeats AR stability.
   - **Position:** it bootstraps from median GPS samples unless `skipBootstrap` is set, then re-derives the object's local pose from the current GPS target and alignment each tick. When `enableArWorldGroupAlignment` ran before the anchor was created, the anchor reads its target from the group's own transform, so it lands where scene-root content of the same GPS point lands, also under the dev world jump.
   - **Corrections:** in the default `snap-when-offscreen` mode an accepted correction is committed **instantly** once no drawable part of the object (children included) is in view at its current pose, in the previous frame or at its target pose. This is the same gate `deferredAnchor` uses.
   - **While the object is on-screen, the commit is suppressed regardless of the correction's size.** A large alignment jump already moves the entire view together, so snapping one object would only show it jumping against the rest.
   - **On-screen exceptions:**
     - the one-time initial placement of a `skipBootstrap` anchor, which must escape the AR origin even while the user is looking
     - a code-lock release (`requestAnchorRelease('code-lock')`)
     - the frame-switch window after an odometry frame switch, when `enableArWorldGroupAlignment` ran before the anchor was created
   - Use the `snap-every-tick` mode when correctness is more important than hiding visible position changes.
   - All options: [`gps-anchor` reference](https://github.com/cs-util-com/location-based-webxr/blob/main/GpsPlusSlamJs_AppFramework/src/visualization/gps-anchor.ts.md).
4. **Use `deferredAnchor`** (deep import `gps-plus-slam-app-framework/ar/deferred-anchors`) for GPS-world content that should follow corrections without moving while you look at it.
   - **Parent:** content added through `deferredAnchor(arWorldGroup, key).add(root)` sits **inside `arWorldGroup`** at its NUE pose (local matrix alignment⁻¹). It requires `enableArWorldGroupAlignment` for the group, which drives it each frame.
   - **Corrections:** when the alignment changes, the anchor keeps its pose relative to the camera while any part of it is in view. It re-places to the latest alignment⁻¹ once it has been out of view.
   - **Exceptions:** until the alignment is mature and no code has voted, it follows the alignment like scene-root content. After an odometry frame switch it follows for a short window. A code lock re-places it once, at once.
   - Content that must stay rigid in odometry for one visit may instead sit in a static inverse-alignment container; never re-solve content outside `arWorldGroup`.

**Worked example:** the [`GpsPlusSlamJs_MinimalExample`](https://github.com/cs-util-com/location-based-webxr/tree/main/GpsPlusSlamJs_MinimalExample) ports the stock three.js `webxr_ar_hittest` example onto this convention. A tap spawns an option 1 floater under `scene` and an option 3 `createGpsAnchor` marker under `arWorldGroup` at the same world pose, so the drift difference is visible. It is the canonical reference for options 1 to 3, for `registerXrFrameUpdate` and for the "Enable GPS AR" controller.

## DOM-Overlay / HUD stacking convention

> **The rule:** every HUD, overlay or button you want visible **in AR** must be a **DOM descendant of the element you pass to `initAR`**.

`initAR(container)` requests the WebXR **`dom-overlay`** feature with `domOverlay.root = container`. During an `immersive-ar` session the browser composites **only that element's subtree** over the camera feed; everything else on the page is hidden until the session ends. `z-index` and `pointer-events` only govern the 2D (pre-AR) layout and cannot fix this.

```html
<!-- Correct: the HUD is inside the initAR container -->
<div id="app">
  <!-- three.js canvas is injected here by initAR -->
  <div id="hud">…</div>
</div>

<!-- Wrong: the HUD is a sibling and vanishes once AR starts -->
<div id="app"></div>
<div id="hud">…</div>
```

```js
await initAR(document.getElementById('app')); // #app's subtree = the overlay root
```

A sibling overlay works in the 2D layout and fails only on real AR hardware, never in a headless test. In this repository a guard (`tests/repo-config/hud-overlay-nesting.test.js`) therefore checks the nesting in every app's `index.html`, so a wrong one fails CI.

## Recording & Replay

With `OpfsStorageBackend` the framework stores recordings like this:

```
/gps-plus-slam/
  └── sessions/
        └── recording-{timestamp}/
              ├── actions/   (one JSON file per recorded Redux action, depth samples included)
              ├── images/    (captured camera frames; older recordings use frames/)
              └── session.json
```

Key APIs:

- `exportSessionAsZip(sessionName, { contributors?, onProgress? })`: bundle a recorded session into a ZIP. Resolves to `{ blob, fileCount }`.
- `replayRecording(zip, options?)`: replay a ZIP recording in a fresh in-memory store and resolve to its final state. For timed playback with a 3D scene, use [`startReplaySession`](#composition-state-wired-to-views).
- `loadActionsFromZip(zip)` / `loadEntriesFromSubdir(zip, subdir)`: read recorded actions or any contributor-defined ZIP subdirectory.

### Adding Your Own ZIP Sections (`ZipExportContributor`)

Apps that ship extra data alongside the standard recording (the recorder app stores `refPoints/` this way) implement a `ZipExportContributor`. Its `contribute` returns the number of files it added:

```typescript
import {
  exportSessionAsZip,
  type ZipExportContributor,
} from 'gps-plus-slam-app-framework/storage';

const refPointsContributor: ZipExportContributor = {
  subdir: 'refPoints',
  contribute: async (addFile) => {
    await addFile('points.json', new Blob([JSON.stringify(myRefPoints)]));
    return 1;
  },
};

const { blob } = await exportSessionAsZip(sessionName, {
  contributors: [refPointsContributor],
});
```

## Modules

Each heading below matches an import subpath (`gps-plus-slam-app-framework/<name>`). The lists name the primary exports; the barrels also export the accompanying TypeScript types.

### `ar/`: WebXR & 3D Scene

WebXR session lifecycle, Three.js renderer setup, image/depth capture, occupancy reconstruction, and replay scene management. Re-exports everything from [`ar/qr`](#arqr-qr-detection-pose--geo-voting).

- **Session lifecycle**
  - `initAR(container, isolationOptions?, features?, callbacks?)`: Start a WebXR AR session with Three.js rendering. `features.requestHitTest` opts the session into the WebXR `hit-test` feature. `callbacks` (`ArSessionCallbacks`) carries ALL per-session host callbacks: `imageCapture`, `tracking` (store + callbacks together), `depth`, `cameraFrame`, `onFrame`, `onRenderError` (the session's first failed render, for a message to the user; the session goes on), `onSessionEnd`. Pass it again with each session (cleared at session end).
  - `endARSession()`: End the active XR session.
  - `rebindTrackingStore(store)`: Points the session's tracking at another store. An app that records every session on one store and resets it with `resetSlamAppState()` does not need it.
  - `createEnableGpsArController()`: Headless "Enable GPS AR" orchestration (support check + permission bundling + sensor watches + `initAR`) with observable state; the app renders its own button over it.
  - `getScene()` / `getArWorldGroup()` / `getCamera()` / `getCurrentArPose()`: Access the live scene graph and pose (see [Scene-Graph Convention](#scene-graph-convention)).
  - `SCENE_NODE`: Canonical scene-node names.
- **Capability gating & diagnostics**
  - `isFullySupported(s)` / `capabilityMessage(s)`: WebXR + geolocation capability gating plus a user-facing message.
  - `probeImmersiveArSupport()` / `probeImmersiveArSupportOutcome()`: Timeout-guarded `immersive-ar` support probe.
  - `getXrErrorMessage(err)`: Human-readable XR error messages.
  - `applyChromiumProjectionLayerWorkaround`: Chromium camera-access tab-crash workaround. Always deletes projection-layer hooks (forces `XRWebGLLayer`; required on every affected build incl. Chrome 150) and additionally persists `baseLayer` only on the affected Chrome window (148.0.7778.12 up to 149.0.7821).
  - `validateArCrashIsolationOptions` / `DEFAULT_AR_CRASH_ISOLATION`: XR session-negotiation diagnostic flags.
- **Frame loops**
  - `registerXrFrameUpdate(cb)`: Per-frame access to the live `XRFrame` + reference space + session (valid only synchronously inside the callback), plus `pose`: the viewer pose the loop already read for the frame (`null` when there is none), so a callback never calls `getViewerPose` again. Enables app-side hit-test and other WebXR features.
  - `registerFrameUpdate(cb)`: Renderer-tick callback without XR specifics.
  - `startHitTestReticle(args)`: Turnkey hit-test reticle driver.
  - `createMeshSurface({ parent, store, getCamera, occlude? })` from [`ar/mesh-surface`](https://github.com/cs-util-com/location-based-webxr/blob/main/GpsPlusSlamJs_AppFramework/src/ar/mesh-surface.ts.md) builds a depth mesh using `MESH_DEPTH` sampling. Pass `surface.pick` as the reticle's `surfacePick` for a smoothed centre cursor. Call `surface.pick({ x, y })` for a raw tap in normalised device coordinates. Set `occlude: true` to write depth with the same mesh; content that sits on the surface, such as the ring, then needs its own lift or depth bias.
- **Camera & image capture**
  - `startImageCapture()` / `stopImageCapture()` / `getImageCaptureFrameCount()`: Toggle and inspect camera frame capture.
  - `ImageCaptureManager`: Configurable camera frame capture pipeline.
  - `CameraBlitCapture`: GPU blit-based camera capture.
  - `CameraFrameSource`: Generic throttled RGBA feed for computer vision.
  - `acquireCameraTexture(...)`: Raw WebXR camera texture access.
  - `ImageQualityGate`, `sharpnessScore`, `highFrequencyEnergyRatio`, `meanLuminance`, `rgbaToGrayscale`: Pure blur/blackness metrics plus the drop/retry verdict policy.
  - `createCaptureFailureTracker(config)`: Warn when capture failures cross a threshold.
  - EXPERIMENTAL burst photo merge, deep imports only (`…/ar/experimental-burst-photo/<file>`) and not covered by semver:
    - `burst-image`: the image type the other files share.
    - `burst-pipeline` (`mergeBurst`): the drizzle merge, kept for 2x.
    - `burst-robust-pipeline` (`mergeBurstRobust`): a 1x merge with homography registration, tile flow, lanczos3 warp, trimmed mean, and a noise and edge-width report.
    - `burst-denoise` (`denoiseSharpenSingle`): the single-frame 1x result, a bilateral filter with a fixed range of 1.5 grey levels, then the shared unsharp mask.
    - `burst-pose-seed` (`transformFromPoses`): a registration start from the AR poses.
    - Its phase correlation and `highFrequencyEnergyRatio` share one radix-2 FFT, `src/ar/fft2d.ts` (internal, not part of the API).
- **Depth & occupancy**
  - `DepthSampler`: Depth buffer sampling with configurable grids.
  - `startDepthCapture()` / `stopDepthCapture()` / `getDepthSampleCount()`: Depth capture lifecycle.
  - `unprojectDepthPoint` / `createDepthUnprojector` / `createDepthGridLookup`: Helpers from depth to 3D points.
  - `createEnvironmentMesh({ parent, mesh, feed, ... })` from [`ar/environment-mesh`](https://github.com/cs-util-com/location-based-webxr/blob/main/GpsPlusSlamJs_AppFramework/src/ar/environment-mesh.ts.md): The reconstructed surface as one unit (grid, mesh and depth feed with one lifetime), for occlusion, picking or a physics collider. Start here; the parts below are what it is built from.
  - `OccupancyGrid`: Voxel occupancy accumulated from the depth stream.
  - `meshOccupiedCells(cells, cellSizeM, options?)`: Turns a sparse voxel set into a face-culled surface + AABB list.
  - `ViewCoverage` from [`ar/view-coverage`](https://github.com/cs-util-com/location-based-webxr/blob/main/GpsPlusSlamJs_AppFramework/src/ar/view-coverage.ts.md): Keeps per cell how many photos saw it and from how far apart.
  - `bresenham3d(...)`: Voxel ray traversal.
- **Replay scene**
  - `initReplayScene(container)` / `disposeReplayScene()`: Create and tear down a 3D replay scene with orbit/FPS controls.
  - `getReplayState()` / `getCameraMode()` / `toggleCameraMode()` / `updateOrbitTarget()` / `getCameraFollower()`: Replay scene controls.
  - `applyReplayAlignment()`: Writes an alignment to the replay scene's `arWorldGroup`, exactly, in the frame it arrives (no smoothing).
- **Archive integrity** (deep import `gps-plus-slam-app-framework/ar/tour-integrity`)
  - `openTourIntegrity` checks a ZIP directory against `manifest.json` and verifies its signature when present. `TourIntegrityGuard` checks entries as they are read.
  - `WholeArchiveCheck` and `checkArchiveCopy` check complete copies. Use the same optional signature context at open and for both copy checks. It defaults to the tour prefix in `ar/tour-signature`.
- **Constants**
  - `WEBXR_TO_NUE`: The basis change from WebXR to NUE.

### `ar/qr`: QR Detection, Pose & Geo Voting

Everything needed to turn a printed QR code into a position observation for the fusion: detection, planar PnP pose solving in plain JavaScript (no OpenCV), physical-size measurement from the depth map, sliding-window pose stabilization, and GPS voting. See [Zero-Install Onboarding](#zero-install-onboarding) for when to use it.

- **Detection**
  - `BarcodeDetectorFrontEnd` / `createBarcodeDetectorFrontEnd()`: QR front end over the native `BarcodeDetector`.
  - `createQrDetectionController(deps)`: The thin, geo-less producer of raw QR observations.
  - `createQrTrackingController(config)`: Higher-level tracking controller with status reporting.
  - `createDetectionScheduler(config)`: Duty-cycle scheduler so detection does not run on every frame.
- **Pose solving**
  - `solveQrPose(input)`: Solve a QR's 6-DoF pose from its four detected corners.
  - `PlanarPnpSquare`: IPPE planar PnP; the OpenCV-free `SolvePnpSquare` implementation.
  - `ippePoseCandidates`, `realIppeCandidates`, `homographyFromCorrespondences`, `nearestRotation3x3`, `rotationToRodrigues`, `solveLinear`: The planar-PnP building blocks (`realIppeCandidates`: only the candidates that can be the true pose).
  - `solveQrPoseMultiView`: One static code's world rotation, solved jointly over several detections from different camera poses (resolves the near-frontal tilt and mirror flip a single frame cannot).
  - `buildObjectPoints`, `intrinsicsFromProjection`, `projectViewPoint`, `composePose`, `invertPose`, `transformPoint`: Pose/intrinsics math helpers.
  - `validateQuad`, `signedQuadArea`, `reprojectionErrorPx`: Quad sanity checks and residual scoring.
- **Physical size from depth**
  - `estimateQrSizeFromDepth(...)` / `createQrSizeAccumulator(options)`: Measure the code's real-world edge length from the depth map instead of hard-coding it.
  - `createQrSizeMeasurer(...)` / `createQrSizeDepthContext(...)`: The shared pieces from depth to size.
- **Stability & derived placement**
  - `aggregateQrPose(...)` / `averageRotation(...)` / `evaluateQrPoseStability(...)`: Sliding-window pose stabilization and a stability verdict.
  - `deriveQrPlacement(...)`, `deriveSolvedQrPose(...)`, `deriveQrSizeM(...)`, `solveQrPoseFromObservation(...)`, `createIncrementalQrPlacement(...)`: Derive size/pose from raw observations on read.
  - `checkQrPlausibility(...)`: Reject poses that contradict the occupancy surface.
- **Geo integration & tooling**
  - `buildQrGpsVotes(input)`: Turn a solved marker pose plus a known marker geo-pose into GPS observations for the fusion pipeline.
  - `localPlaneToEnu(...)` / `offsetGeo(...)`: Conversions between the local plane, ENU and geo coordinates.
  - `parseQrLevel(...)` / `fetchQrLevel(...)`: Load and validate a QR "level" descriptor (marker layout + geo poses).
  - `createQrDebugView()`: Shared 3D debug axis + cube overlay for a detected code.

### `sensors/`: GPS, Orientation & Permissions

- **GPS**
  - `startGpsWatch(onPos, onErr?)` / `stopGpsWatch()`: Start and stop watching GPS position.
  - `getGpsErrorMessage(error)`: Human-readable GPS error messages.
  - `createGpsErrorHandler(showError)`: An error callback for `startGpsWatch` that logs the error and passes a user-facing message to `showError`.
- **Orientation**
  - `startOrientationWatch(cb)` / `stopOrientationWatch()`: Device orientation events.
  - `startAbsoluteOrientationWatch(...)` / `stopAbsoluteOrientationWatch()` / `getLatestAbsoluteOrientation()` / `isAbsoluteOrientationAvailable()`: `AbsoluteOrientationSensor` capture where the platform supports it.
- **Permissions**
  - `checkAllPermissions()` / `requestAllPermissions()`: Probe or request camera, GPS, orientation and XR permissions together.
  - `requestWebXRWithDepthPermission()`: Combined XR + depth permission prompt.
  - `checkGeolocationPermission()`, `checkCameraPermission()`, `checkOrientationPermission()`, `checkWebXRSupport()`, `checkFileSystemPermission()` (and their `request*` counterparts): Individual probes.

### `state/`: Store, Recording & Replay

- **Store factory**
  - `createSlamAppStore(options)`: Composable store factory (see [Composing With Your Own Slices](#composing-with-your-own-slices)).
  - `createPersistenceMiddleware(options)`: Middleware factory used internally by `createSlamAppStore`.
  - `resetSlamAppState()`: Action that returns every slice not named in `keepOnReset` to its initial state, for the next session on the same store. Its type is outside every persisted prefix, so it is never saved.
  - `SlamAppCompassOptions`: The compass opt-ins a `readCompassOptions` getter returns.
  - `wireStoreSubscribers(store, deps)`: Re-exported from [`composition/`](#composition-state-wired-to-views).
  - `subscribeToSelector(store, selector, cb)`: Selector-scoped store subscription.
- **Recording**
  - `recordingReducer`: Recording lifecycle slice (built into the factory).
  - `startSession()` / `endSession()` / `recordDepthSample()` / `recordWriteFailure()`: Recording lifecycle actions.
  - `recordGpsEvent(payload)`: Record a paired AR+GPS observation.
  - `setZeroPos(...)` / `add2dImage(...)`: Core-library actions re-exported for convenience.
  - `createGpsPositionHandler(config)`: Factory that adapts `GeolocationPosition` to a store dispatch. By default (`absoluteOrientation: 'auto'`) it also starts the `AbsoluteOrientationSensor` watch at the first fix of a recording, so the core's compass cold start gets its reading in every app; a clean no-op off Chrome Android, `'off'` opts out.
  - `buildRawGpsPoint(...)` / `buildRecordGpsEventPayload(...)` / `updateDeviceOrientation(...)` / `eulerToQuaternion(...)`: The pieces behind that handler.
  - `captureGpsAnchorSample(arPose, gpsPoint, options?)`: Sample a paired AR pose + GPS point for anchoring.
- **Replay**
  - `replayRecording(zip, options?)`: See [Recording & Replay](#recording--replay).
  - `ReplayEngine`: Lower-level timed action playback with pause/resume/speed; `new ReplayEngine({ timestampOf })` paces by an app's own reader (`startReplaySession` takes the same option).
  - `extractActionTimestamp(...)` / `payloadEpochTimestamp(...)` / `computeInterActionDelay(...)`: Replay timing helpers. `extractActionTimestamp` knows the framework's actions only; an app's reader handles its own timed actions (`payloadEpochTimestamp` for one timed by `payload.timestamp`) and hands every other action to it.
  - The desktop-replay composer is deep-imported: `…/composition/replay-session` (also published as `…/state/replay-session`) and `…/state/replay-occupancy-subscriber`. They are kept out of this barrel so that importing `state` does not eagerly pull in the AR/scene stack.
- **Tracking state**
  - `trackingReducer`, `poseReceived`, `poseLost`, `originReset`, `resetTracking`: The AR tracking state machine.
  - `selectTrackingPhase`, `selectLastValidPose`, `selectLostFrameCount`, `selectLastSensorOrientation`: Tracking selectors.
- **Tracking quality & onboarding**
  - `trackingQualityReducer`, `createTrackingQualityListenerMiddleware(...)`, `computeTrackingQualityReport(...)`: Convergence, residual consensus, GPS accuracy, coverage, and GPS-vs-fused divergence metrics.
  - `selectTrackingQuality` / `selectRecentAlignments`: Quality selectors.
  - `computeOnboardingGuidance(...)` / `selectOnboardingGuidance`: Derive "keep walking / you're good" guidance from the current alignment phase.
- **QR slice (opt-in)**
  - `qrDetectedReducer`: Wire it yourself via `extraReducers: { qrDetected: qrDetectedReducer }`; it is not a built-in of `createSlamAppStore`.
  - `recordQrDetection`, `recordQrSizeEstimate`, `pruneQrDetections`, `clearQrMarker`, `clearAllQrMarkers`, `setQrMaxHistory`: Actions.
  - `selectQrMarkers`, `selectStableQrPose`, `selectDerivedQrPlacement`, `selectResolvedQrSizeM`, `selectQrPoseStability`, …: Selectors.
- **Measured lengths and areas (opt-in, deep imports)**
  - `measurementsOfRecording(actions)` (`…/state/recording-measurements`): What was measured in a recording, as plain data. `measurementsInPhotoFrame(measurements)` puts it where the recording's photos are.
  - `measurementsReducer` and its actions (`…/state/measurements-slice`), `selectMeasurementsView` (`…/state/measurements-view`): The slice of rays behind it, for an app that measures.
- **Selectors over the fused state**
  - `selectAlignmentMatrix`, `selectGpsPositions`, `selectOdometryPositions`, `selectOdometryRotations`, `selectZeroReference`, `selectFrameTilesInWebXR`.

### `composition/`: State Wired to Views

Modules that connect the store to the scene and the maps, kept out of `state/` because they import `visualization/` and `ar/`. Each is deep-imported (no barrel); the older `…/state/<name>` paths re-export them unchanged.

- `wireStoreSubscribers(store, deps)` (`…/composition/store-subscribers`): the bridge from store state to visualization updates, shared by the live and replay paths. A map overlay that passes `isVisible()` is not redrawn or re-centred while hidden; the returned unsubscribe function carries `refreshMap()`, which the caller runs once when the map is shown again.
- `startReplaySession(options)` (`…/composition/replay-session`): desktop replay of a recorded action list. It puts the store, the replay scene, the bridge above, occupancy reconstruction and a `ReplayEngine` behind one controller. `wireLayers` adds an app's own layers on its scene (the RecorderApp's replay mode is built this way).

### `storage/`: OPFS, ZIP, File System

- **Backends**
  - `StorageBackend`: Abstract storage interface (implement your own).
  - `OpfsStorageBackend`: OPFS-based `StorageBackend`.
  - `NullStorageBackend`: No-op backend for tests and replay.
- **OPFS sessions**
  - `initOpfsStorage()`: Initialize the OPFS file-system layer.
  - `createSession(timestamp)` / `listSessions()` / `getSessionHandle()`: Session lifecycle on disk.
  - `writeSessionMetadata(...)` / `checkStorageQuota()`: Metadata and quota.
  - `formatTimestamp`, `formatActionFilename`, `formatFrameFilename`: Canonical on-disk naming.
- **ZIP export** (usage: [Recording & Replay](#recording--replay))
  - `exportSessionAsZip(sessionName, options?)`: Export a session of the standard OPFS layout by name. `exportSessionHandleAsZip(sessionHandle, options?)` does the same for a directory handle you hold.
  - `ZipExportContributor`: Hook for adding your own ZIP subdirectories on export.
  - `syncToExternalZip(...)` / `downloadZip(...)`: Write out to an external file handle or trigger a download.
  - `embedCoverageInSessionJson(...)`: Embed H3 coverage cells into `session.json`.
- **ZIP import**
  - `loadActionsFromZip(zip)`: Parse recorded actions from a ZIP file.
  - `loadEntriesFromSubdir(zip, subdir)`: Read entries written by a contributor on import/replay.
  - `loadSessionMetadataFromBlob(blob)` / `loadGpsPathFromBlob(blob)` / `readZipEntries(zip)`: Metadata, GPS path, raw entries.

- **Between two pages of one site**
  - `handOverScan(nav, scan)` / `findScan(nav, asked)` / `takeScan(nav, id)` (`…/storage/scan-handover`): a second copy of a recording's zip in the browser's storage, for the page that makes a splat of it. Its record is written last and makes it exist.
  - `createKeptFileHandles(store)` (`…/storage/kept-file-handles`): file handles kept across reloads.
  - `scanFileHandles()` (`…/storage/scan-file-handles`): the file a person chose for a scan, for the page that makes the splat.
  - `hasUnfinishedScan(nav)` (`…/storage/unfinished-scans`): whether the recorder still has a scan that never became a zip. Reads only.

### `osm-bridge/`: Persistent OSM Tile Store

OPFS-backed persistence for the OpenStreetMap data that the repository's `osm-h3` library caches. The store interface is declared structurally, so the framework does not depend on that library.

- `openPersistentOsmStore({ storage?, warn? })`: Open the browser's shared OSM store, or resolve to `undefined` when there is none. Never throws.
- `OpfsOsmBlobStore`: The store class (`get`, `put`, `delete`, `keys`, `stats`).
- `openOsmStoreDirectory(...)`, `OSM_STORE_DIR`, `fileNameFor(key)`, `keyForFileName(name)`: The directory and file naming behind it.

### `geo/`: H3 Spatial Indexing

H3-based proximity matching for GPS-anchored points.

- `gpsToH3(lat, lng)`: Convert GPS coordinates to an H3 cell index.
- `findNearbyGeoAnchor(lat, lng, knownAnchors)`: Find a known geo-anchored point near a GPS position.
- `h3CellsMatch(a, b)` / `isH3Index(id)`: Compare indices; check that a string looks like an index of `H3_RESOLUTION`.
- `approxDistanceMetres(lat1, lon1, lat2, lon2)`: Approximate distance between two coordinates.
- `gpsPathToCoverageCells(path)`: Turn a recorded GPS path into the set of cells it covers.
- `clusterCellsByZoom(cells, targetRes)`: Coarsen cells to an H3 resolution for map display (via H3 parents, never string truncation).
- `H3_RESOLUTION`: The H3 resolution used (11, about 25 m cell edge).

### `visualization/`: Three.js & Maps

- **Alignment**
  - `enableArWorldGroupAlignment(options)`: Set the `arWorldGroup` to the store's newest alignment matrix. **Call this once after AR starts** (see [Applying the alignment](#applying-the-alignment)).
  - `createAlignmentLerper()`: A smoothing alignment-matrix interpolation for an app that drives its own group; the framework's binding does not use it.
  - `clampedAlpha(...)` / `DEFAULT_LERP_RATE`: Frame-rate-independent lerp helpers.
- **Placement**
  - `createGpsAnchor(options)`: GPS-anchored placement helper for one Three.js object (see [placement option 3](#four-options-for-placing-your-own-object3d)).
  - `nueToArLocal(...)` / `worldNueToGps(...)`: Conversions from GPS-aligned NUE space to AR-local space and to GPS coordinates.
  - `createReticleMesh()` / `updateReticle(...)`: Hit-test reticle.
  - `pointerToNdc(...)` / `raycastPointer(...)` / `pickWorldPoint(...)`: Engine-free desktop raycast helpers.
- **Wayfinding HUD**
  - `createWayfindingHud(options)` / `validateWayfindingHudOptions(...)`: Frustum-locked target indicators (edge arrows for off-screen targets, on-screen rings, distance labels, hysteresis deadband) parented to the camera.
  - `computeTargetPlacement(...)` / `formatDistanceLabel(...)` / `getHudFrustumExtents(...)`: The pure seam the HUD is built on.
- **Occupancy & occlusion**
  - `OcclusionMesh`: Persistent depth-only occluder built from the occupancy grid, so real geometry hides virtual content. `getTriangles()` hands its surface to a physics engine as `{ positions, indices }`. Its `'view-coverage'` style draws the surface as lines that turn from pale to green by a level per cell.
  - `OccupancyCubesVisualizer` / `pickNearestSubset(...)`: Instanced debug cubes of the occupancy grid.
- **Markers & overlays**
  - `GpsEventVisualizer`: Three.js spheres for GPS event positions. While `setVisible(false)` is in force no sphere is built, and markers for fixes and snapshots that arrive then are not built later; the alignment-snapshot positions are still kept.
  - `createGpsCompassCubes()`: Cardinal direction indicator cubes.
  - `createStandingFigure(options)`: A flat picture of a person that stands in the scene and turns towards the viewer, with poses, fade and shadows.
  - `createTextSprite(options)`: Canvas-backed text sprite.
  - `createCss3dRendererManager()`: CSS3D renderer for HTML-in-3D overlays.
  - `LeafletMapOverlay`: 2D Leaflet map integrated via CSS3D into a 3D scene (needs the optional `leaflet` peer). In heading-up mode, `updatePosition()` points the map's north edge at true north of the scene root (the GPS-world frame, where the camera already carries the alignment); seen through the live camera, the map then shows the live view direction ahead, also between GPS fixes.
  - `buildMapData(input)` / `drawMapData(map, data, options)` / `addAccuracyCircles(...)`: Shared trajectory model and drawing routine (raw GPS, fused path, alignment snapshots, per-event accuracy circles).
  - `createPerfStatsOverlay(options)`: Shared Stats.js FPS/MS/MB panel row.
- **Ground look**
  - `installGroundPaint(material, uniforms)` / `createGroundPaintUniforms(settings?)` / `configureGroundPaint(uniforms, settings)`: A shader patch that mottles a lit ground material's colour with world-anchored, texture-free value noise (three octaves, each faded by the pixel's footprint) and can exaggerate its relief toward the sun. It chains onto the material's earlier `onBeforeCompile` and program cache key; off by default.
  - `createGroundPaintPlane(firstFrame)`: The session's noise plane; `offsetFor(origin)` gives the offset that keeps the pattern on the ground when the scene re-anchors.
  - `groundPaintFactor(...)`: The patch's CPU mirror, the factor the shader multiplies the colour by.
- **Camera & housekeeping**
  - `createCameraFollower()`: Camera that tracks a moving target.
  - `buildCameraFrustum(...)`, `isObjectInCameraFrustum(...)`, `isPointInCameraFrustum(...)`, `isSphereInCameraFrustum(...)`: Visibility tests (general-purpose; the anchors' view gate uses its own test, `isAnchorInView` in `ar/anchor-visibility`).
  - `disposeObject3D(obj)` / `disposeMeshArray(meshes)`: Safe Three.js disposal.
  - `VIS_COLORS`: Consistent color palette for visualizations.

### `core/`: Curated Re-Exports of the Alignment Core

A curated surface over `gps-plus-slam-js`, so apps need only **one** direct npm dependency and coordinated releases only have to move the framework's dependency range. Library-only consumers (no framework) can still depend on `gps-plus-slam-js` directly.

- `webxrToNUE`, `calcGpsCoords`, `calcRelativeCoordsInMeters`, `isIdentityMatrix4`: Coordinate transforms.
- `magneticHeadingFromEnuQuat`, `arNorthBearingDeg`: Absolute-orientation heading kernels.
- `RootState` / `LibraryRootState`: The same core type under two names, because the framework also exports a `RootState` for its own store shape. Import `LibraryRootState` when you need to disambiguate.

### `utils/`: Logging & Helpers

- `cutPicture(image, { crop: true })` removes a plain background and trims transparent margins. Omit the options to keep the original dimensions. Import it or the separate colour and alpha cut `cutBackground` from `gps-plus-slam-app-framework/utils/cut-background`.
- `createLogger(channel)`: Channeled logger with level control.
- `getLogBuffer()` / `clearLogBuffer()` / `subscribeToLogs()` / `setGlobalLogLevel()`: Inspect, subscribe to, or configure the in-memory log ring.
- `computeFusedPath(input)` / `fusedGpsFromOdom(...)`: Compute a fused GPS+odometry path.
- `createFailureTracker(config)`: Track failure rates with configurable thresholds.
- `mapWithConcurrencyLimit(items, limit, mapper)`: Async map with bounded concurrency.
- `geodesicAngleRad(a, b)`: Rotation angle between two unit quaternions, in radians.
- `formatFileSize(bytes)` / `listFormatter.format(items)`: Human-readable sizes and comma/and lists.
- `validateOptionFields(options, defaults, specs)`: Validation for persisted option groups; a missing or bad value falls back to its default.
- `runAllThenThrow(steps)` (deep import `…/utils/run-all-then-throw`): Run every teardown step, then rethrow the first error.
- `undoAll(undo, what)` (deep import `…/utils/undo-all`): Run a list of clean-up steps last first; one that throws is warned about and the rest still run.
- `measurePoint(rays)` (deep import `…/utils/measured-point`): Where rays aimed at one spot from several places meet, its expected error, and whether a ray missed. `errorAlongM(point, direction)` gives that error in one direction.
- `outlineArea(points)`, `pathLengthM(points)`, `levelDistanceM(a, b)`, `heightDifferenceM(a, b)` (deep import `…/utils/measured-shape`): Lengths and areas of points in space.
- `driveProxyBaseUrl(hostname)` (deep import `…/utils/drive-proxy-url`): The Drive CORS proxy a page calls, its own `/api/drive-proxy` on every deployment and production's on a dev host.

### `types/`: Shared Type Definitions

AR and geo type definitions (`DepthPoint`, `DepthSample`, `LatLong`, `KnownGeoAnchor`, …) used across modules.

### `licensing/`

`COMMUNITY_LICENSE_KEY`: The core library's built-in key, the default of `createSlamAppStore`.

### `weather/`: Weather Of A Place And Hour

- `createWeatherSource({ fetch, store, random })`: the weather as plain numbers from MET Norway (everywhere) or Bright Sky (part of Europe), whichever answers first in an order drawn once per device. `load(place, atMs)` starts the work and returns; `at`, `range`, `credit` and `status` read from memory; `subscribe` tells of news.
- Answers stay in the store you pass (`indexedDbKeyValueStore` of `…/storage`, or null), so weather loaded once works without a network: rain, snow, fog and visibility for 24 hours after the request, clouds, wind and temperature to the end of the forecast.
- A service learns the place rounded to 0.1 degree and is asked again after 3 hours at the earliest. Both allow commercial use and ask for a credit: show `credit(place)` with its two links.
- Past hours come from Bright Sky only and have gaps where the stations did not report; `at` fills a missing cloud cover from the nearest hour within 3 hours, `range` gives the hours as they are.
- `weatherState(hour)`: `dry`, `drizzle`, `rain`, `snow`, `fog`, or `unknown` where no amount is known; clouds alone never make rain.
- Not in the root barrel: import it from `…/weather`.

### `test-utils/`: Test Helpers

Browser mocks, ZIP helpers and test-data generators for your own tests. Deep imports only (for example `…/test-utils/browser-mocks`); see [Peer Dependencies](#peer-dependencies) for what they need.

## Development

The framework lives in the [`location-based-webxr`](https://github.com/cs-util-com/location-based-webxr) repository, together with the example apps and the landing page.

```bash
cd GpsPlusSlamJs_AppFramework
pnpm install
pnpm test          # format + lint + typecheck + unit tests
pnpm run build     # build with tsdown
```

### Project Structure

```
src/
├── ar/             # WebXR session, capture, occupancy, replay scene
│   └── qr/         # QR detection, pose (planar PnP), size-from-depth, GPS vote
├── composition/    # State wired to views: store subscribers, desktop replay session
├── core/           # Curated re-exports of the alignment core
├── geo/            # H3 spatial indexing
├── licensing/
├── osm-bridge/     # OPFS store for OSM data
├── sensors/        # GPS, orientation, permissions
├── state/          # createSlamAppStore, recording, replay, persistence middleware
├── storage/        # OPFS, ZIP export/import, StorageBackend
├── test-utils/     # Test helpers (browser mocks, ZIP helpers)
├── types/          # Shared type definitions
├── utils/          # Logger, fused-path, concurrency, formatters
├── visualization/  # Three.js markers, maps, HUD, camera helpers
└── weather/        # Weather of a place and hour, kept for offline use
```

## License

This framework is licensed under **Apache 2.0**: see [LICENSE](https://github.com/cs-util-com/location-based-webxr/blob/main/LICENSE).

It depends on [gps-plus-slam-js](https://www.npmjs.com/package/gps-plus-slam-js), a closed-source library that is distributed via npm under its own license. The EULA in that package has the full terms.

There is no license setup: a free key is built in, and each new library release brings a fresh one that is valid for about a year. If you update your packages now and then, you never have to think about it. Only an app that has not been updated for about a year needs one update to keep running.
