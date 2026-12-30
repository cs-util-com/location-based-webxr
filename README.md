# Location-Based WebXR

> [It was almost impossible because it was.. the dream was so big](https://www.youtube.com/watch?v=zhl-Cs1-sG4) - Giorgio Moroder 🎶

**Stable outdoor AR in the browser - no native app, no VPS, and no server for positioning: the fusion runs on the phone**

Three.js + GPS + WebXR sensor fusion that keeps 3D content pinned to real-world coordinates as the user walks.

AR runs on Android phones in Chrome with ARCore; iOS Safari has no WebXR AR. The recorder's replay, the physics demo's replay and the wayfinding walk simulator also run in a desktop browser; the OSM demo and the tour editor are desktop pages.

[![npm version](https://img.shields.io/npm/v/gps-plus-slam-app-framework.svg)](https://www.npmjs.com/package/gps-plus-slam-app-framework)
[![npm downloads](https://img.shields.io/npm/dm/gps-plus-slam-app-framework.svg)](https://www.npmjs.com/package/gps-plus-slam-app-framework)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%E2%89%A526-brightgreen.svg)](https://nodejs.org/)

<p align="center">
  <a href="https://gps.csutil.com"><strong>Live Demos & Examples →</strong></a>
</p>

---

- Build **outdoor AR apps** like navigation, GPS-anchored scavenger hunts or location-triggered tour guides in the browser, with accurate AR content. The pages load over the network like any web page; the GPS+AR fusion then runs on the device.
- Get stable world-anchored coordinates from a **client-side sensor fusion** pipeline that incrementally refines a GPS-to-AR alignment matrix using outlier-rejected observations.
- Compose your app from a Redux-based framework: you plug in `extraReducers` and a storage backend, and it handles WebXR sessions, GPS sensors, recording and replay.
- Ship location-based AR experiences as static web pages: no App Store review, no native SDK dependency, nothing for the user to install.

## What You Can Build With It

- **Outdoor AR navigation** - arrows and waypoints anchored to real-world GPS coordinates.
- **GPS-anchored 3D content** - drop persistent 3D objects at lat/lon and have them stay put as the user walks.
- **AR tour guides and museum trails** - content keyed to location, surfaced when the user is nearby.
- **Location-based games** - geocaching, scavenger hunts, AR games tied to physical places (networking between players is up to your app).
- **Field-data capture tools** - record synchronized GPS, AR poses, camera frames, and depth as reusable datasets for 3D reconstruction (COLMAP / Gaussian splatting), alignment-quality evaluation, desktop replay, geo-anchored site documentation, and ML training.
  - The recorded zips can be opened directly in third-party reconstruction tools such as [colmapview.github.io](https://colmapview.github.io/) or [LichtFeld-Studio](https://github.com/MrNeRF/LichtFeld-Studio).

## Quick Start: Try It on Your Phone

The fastest way to evaluate the tracking is to open an app from **<https://gps.csutil.com>** on a WebXR-capable phone, step outside, drop an object, and walk around it:

- **[Demo](https://gps.csutil.com/starter/)**: place a persistent anchor and share its link.
- **[Recorder](https://gps.csutil.com/recorder/)**: the example app for evaluating the tracking accuracy.

[Packages](#packages) lists the other apps with their links.

## Quick Start: Build Your Own App

Install the framework and its required peer dependencies:

```bash
pnpm add gps-plus-slam-app-framework three @zip.js/zip.js h3-js
```

```ts
import { createSlamAppStore } from 'gps-plus-slam-app-framework/state';
import { initAR } from 'gps-plus-slam-app-framework/ar';
import { startGpsWatch } from 'gps-plus-slam-app-framework/sensors';
import { NullStorageBackend } from 'gps-plus-slam-app-framework/storage';

// 1. Compose the store. Use OpfsStorageBackend for durable recording.
const store = createSlamAppStore({
  storageBackend: new NullStorageBackend(),
});

// 2. Start the WebXR AR session.
await initAR(document.getElementById('app')!);

// 3. Wire GPS into the store.
startGpsWatch(
  (pos) => {
    /* dispatch into store */
  },
  (err) => {
    /* handle error */
  }
);
```

- **A runnable app to start from:** [`GpsPlusSlamJs_MinimalExample`](GpsPlusSlamJs_MinimalExample/), a GPS + AR hit-test session with tap-to-place.
- **The full API**, including the extension hooks (`extraReducers`, `extraMiddleware`, `ZipExportContributor`): the [framework README](GpsPlusSlamJs_AppFramework/README.md).

## Zero-Install Onboarding

Because everything runs in the browser, there is no native build to ship, no store review to wait on, and nothing for the user to download.

The shortest path in is a single QR code: the user points their phone's camera at it and the AR scene opens **directly in the browser**. From there you have two ways to ground the content, and you can pick per experience:

- **Use the QR code as a surveyed reference point.** This needs a code at a known, surveyed spot. The framework detects it in the camera feed, solves its pose, and feeds each detection as a position observation into the **same** fusion pipeline as the phone's own GPS. A few detections in a row already correct the GPS↔AR alignment, which can get as accurate as the survey of the code, not better. The fusion then continues with the ordinary GPS readings as the user walks, so the content also holds when people roam away from the code.
- **Or let GPS+SLAM do the grounding.** Many experiences have no code at a surveyed spot, for example when it is printed on flyers the user carries around. Others skip continuous QR detection to save battery. The code then only _opens_ the experience, and the content relies on the GPS+SLAM fusion alone. That alignment improves as the user walks, and how fast it converges depends on the device, the place and the GPS track: see [How It Works](#how-it-works-sensor-fusion--outdoor-stability).

## How It Works: Sensor Fusion & Outdoor Stability

A common assumption is that markerless WebXR will drift badly or make content "jump" in large, visually uniform outdoor spaces (open parks, grass fields), because classic visual SLAM leans on camera feature points that are sparse there. Which layer does what decides whether this fits your use case:

- **Visual-inertial tracking is handled by the WebXR runtime (ARCore on Android), not by this library.** The device's own AR stack already fuses the camera with the IMU to produce local 6-DoF odometry, which stays usable through short stretches of sparse visual features. This framework **consumes** that odometry rather than re-implementing it.
- **What this framework adds is GPS↔AR alignment.** `gps-plus-slam-js` continuously aligns the local AR odometry with GPS, refining the fit **live as the user moves** rather than re-snapping, so placed content does not teleport on every GPS update. Placement helpers (`createGpsAnchor`) can even defer corrections until an object is off-screen, so the user does not watch content being repositioned; a large alignment change does not override that, because the whole AR view moves with it together, in one frame, rather than one object snapping under the user's gaze.
- **Global placement is as accurate as GPS; local placement can reach sub-meter consistency after some walking.** The estimate has no evidence until the user moves: standing still tells it about receiver noise, walking tells it about geometry. The fusion is what keeps locally-placed content sitting on its spot as the user walks around it. How _fast_ it converges is deliberately not quoted as a single number here: the project's own measurement over 51 recordings is less flattering than the rules of thumb that circulate.

This suits large-scale outdoor AR, such as a walking trail with arrows pointing the way, treasure-hunt markers hidden around a field, or info labels pinned to statues and buildings, provided you treat global placement as GPS-accurate and local stability as motion-dependent rather than guaranteed. If your use case needs accuracy before the user has walked, anchor the content to a printed QR code at a surveyed spot instead (see [Zero-Install Onboarding](#zero-install-onboarding)).

For the full rationale, caveats, and the VPS-free positioning model, see the [framework's "Why use GPS+SLAM?" section](GpsPlusSlamJs_AppFramework/README.md#why-use-gpsslam-visual-stability-beyond-raw-gps).

### Architecture

```
┌──────────────────────────────────────────────────┐
│  Your App                                        │
│  (UI, screen flow, app-specific reducers)        │
├──────────────────────────────────────────────────┤
│  gps-plus-slam-app-framework   ← this repo       │
│  (WebXR, Three.js, sensors, storage, replay,     │
│   composable store factory with extension hooks) │
├──────────────────────────────────────────────────┤
│  gps-plus-slam-js              (npm package)     │
│  (GPS/AR alignment, outlier rejection, GPS math) │
└──────────────────────────────────────────────────┘
```

Your app composes its own state, screen flow, and visuals on top of the framework via `createSlamAppStore({ extraReducers, extraMiddleware, storageBackend })`. The framework never imports from your app, and the core never imports from the framework.

The core, [`gps-plus-slam-js`](https://www.npmjs.com/package/gps-plus-slam-js), is pure TypeScript with a Redux-based state store and works without this framework. All of its computation runs on the device, and it makes no network requests.

## Packages

The framework, and the apps to learn from, smallest first:

- [`GpsPlusSlamJs_AppFramework`](GpsPlusSlamJs_AppFramework/) - the reusable AR+GPS framework (npm package): WebXR session management, Three.js visualization, GPS sensors, OPFS+ZIP record/replay, composable store.
- [`GpsPlusSlamJs_MinimalExample`](GpsPlusSlamJs_MinimalExample/) ([live](https://gps.csutil.com/minimal/)) - the smallest consumer of the framework and your starting template: an Enable GPS AR button, a reticle and tap-to-place, contrasting an uncompensated floater cube with a drift-corrected `createGpsAnchor` marker.
- [`GpsPlusSlamJs_AnchorStarter`](GpsPlusSlamJs_AnchorStarter/) ([live](https://gps.csutil.com/starter/)) - the public "Demo": GPS-anchored placement that persists in the URL (`?show=`), so an anchor can be shared across devices.
- [`GpsPlusSlamJs_RecorderApp`](GpsPlusSlamJs_RecorderApp/) ([live](https://gps.csutil.com/recorder/)) - the full-featured reference app, also used to debug alignment and contribute test data.
  - Records WebXR AR poses, GPS positions, optional camera frames, and optional depth samples.
  - Exports the session as a self-contained ZIP file you can email, version-control, or share.
  - Replays the ZIP on a desktop with full 3D scene reconstruction.

Focused demos of individual capabilities:

- [`GpsPlusSlamJs_QrTrackingDemo`](GpsPlusSlamJs_QrTrackingDemo/) ([live](https://gps.csutil.com/qr-demo/)) - QR tracking end to end: detect any printed QR, measure its physical size from the depth map, and glue a pose overlay to it. Runs on an Android phone with ARCore; its Playwright test drives it with faked camera frames, as the automated part of the on-device check.
- [`GpsPlusSlamJs_PhysicsDemo`](GpsPlusSlamJs_PhysicsDemo/) ([live](https://gps.csutil.com/physics/)) - physics balls bounce off the reconstructed occupancy mesh of a real space, live in AR or against a replayed recording on the desktop.
- [`GpsPlusSlamJs_WayfindingHudDemo`](GpsPlusSlamJs_WayfindingHudDemo/) ([live](https://gps.csutil.com/wayfinding/)) - the wayfinding HUD: edge arrows for off-screen targets, on-screen rings, live distance labels, and an anti-flicker hysteresis deadband. Runs in AR on a phone or as a WASD walk simulator on the desktop.
- [`GpsPlusSlamJs_OsmDemo`](GpsPlusSlamJs_OsmDemo/) ([live](https://gps.csutil.com/osm/)) - scores OpenStreetMap data into a hex grid beside extruded 3D buildings. Desktop only.
- [`GpsPlusSlamJs_TourViewer`](GpsPlusSlamJs_TourViewer/) ([live](https://gps.csutil.com/tour/)) - location-based AR tours started from a printed code: a guided setup to host a tour, print and hang its code and create it in AR, a desktop editor (`/tour/edit`), and the visitor's page that a scanned code (`?qr=`) opens into AR. Tour zips hosted on cloud storage are read via HTTP range requests.

Building blocks and data you can use on their own:

- [`GpsPlusSlamJs_Osm`](GpsPlusSlamJs_Osm/) - `osm-h3`, a library that indexes OpenStreetMap data per H3 cell and scores what each cell affords ("can you walk here, play here, spawn an object here"). It needs neither the framework nor AR.
- [`GpsPlusSlamJs_DesignSystem`](GpsPlusSlamJs_DesignSystem/) - the HUD design system of the AR apps, as plain HTML and CSS.
- [`GpsPlusSlamJs_ExampleRecordings`](GpsPlusSlamJs_ExampleRecordings/) - real-world recorder session ZIPs (data only, not a package), so you can exercise replay without going outside first.

The remaining folders are internal parts of the website, the demos and the tour editor: [`GpsPlusSlamJs_Globe`](GpsPlusSlamJs_Globe/), [`GpsPlusSlamJs_EditorKit`](GpsPlusSlamJs_EditorKit/), [`GpsPlusSlamJs_Landing`](GpsPlusSlamJs_Landing/), [`GpsPlusSlamJs_SiteWorker`](GpsPlusSlamJs_SiteWorker/) and [`GpsPlusSlamJs_OsmTiles`](GpsPlusSlamJs_OsmTiles/).

## Developing This Repository

[CONTRIBUTING.md](CONTRIBUTING.md) covers the development setup, the tests to run before a pull request, the coding standards, and the pull request process.

### Build the Framework from Source

```bash
pnpm --filter gps-plus-slam-app-framework build
```

### Test One Package

```bash
pnpm run test:framework       # framework
pnpm run test:recorder:unit   # recorder, unit tests only
pnpm run test:recorder:e2e    # recorder, E2E tests only
pnpm run test:starter         # anchor starter
pnpm run test:example         # minimal example
```

The root [`package.json`](package.json) has a `test:*` script for every other package. A full gate run records its per-stage times in a gitignored `docs/test-timings.md` per package (see [`scripts/test-timing/README.md`](scripts/test-timing/README.md)). The checks of the workspace itself are in `tests/`.

### Deployment (gps.csutil.com)

All public pages share one origin and are built into a single `dist-site/` directory:

```bash
pnpm run build:site   # framework + every app + landing, into one dist-site/
```

- The landing page ([`GpsPlusSlamJs_Landing`](GpsPlusSlamJs_Landing/)) is served at `/`, and each app at the path of its live link above, built with that path as its Vite `base`. The build adds `/legal/`, `/blog/` (rendered from the project wiki) and `/lookdev/` (a preview page of the design system).
- The Cloudflare Git integration runs this command and serves `./dist-site` as static assets, with [`GpsPlusSlamJs_SiteWorker`](GpsPlusSlamJs_SiteWorker/) answering `/api/*` (see [`wrangler.toml`](wrangler.toml)).
- The workflow [`deploy-site.yml`](.github/workflows/deploy-site.yml) deploys by hand from `main`: it builds, uploads, checks the preview with [`scripts/check-site.mjs`](scripts/check-site.mjs.md), goes live and checks the live site, both times every page and every built file. `gh workflow run deploy-site.yml` starts it, `-F go_live=false` stops after the preview, `-f version=<id>` puts an earlier version live again and checks it afterwards (cancel a running deploy first, a rollback queues behind it). Where bot protection keeps the runner from the live address, the run ends green with a warning, provided the preview address of that version is whole. It needs the repository secrets `CLOUDFLARE_API_TOKEN` and `SENTRY_AUTH_TOKEN`: the build sends its source maps to the error service, and a missing token or a failed upload fails the run. `-F without_source_maps=true` deploys without them, for when that service is down.
- [`scripts/build-site.mjs`](scripts/build-site.mjs) asserts that every built URL resolves under its app's base, so a misrouted asset fails the deploy instead of 404-ing in production. Its steps are described in [`scripts/build-site.mjs.md`](scripts/build-site.mjs.md).
- Every app's build serves the licences of the libraries it bundles from its own `third-party-licenses/` folder ([`scripts/third-party-licences.mjs.md`](scripts/third-party-licences.mjs.md)).

## License

The framework, the apps and the examples in this repository are licensed under the [Apache License 2.0](LICENSE).

The framework builds on the core alignment library [`gps-plus-slam-js`](https://www.npmjs.com/package/gps-plus-slam-js), which is **closed-source** and distributed via npm under a proprietary license. The license terms are in its [EULA](https://www.npmjs.com/package/gps-plus-slam-js).

A free community license key ships inside `gps-plus-slam-js` and the framework uses it by default, so you can start building right away - no signup or API key request process required. Each new library release brings a fresh key that is valid for about a year. If you update your packages now and then, you never have to think about it. Only an app that has not been updated for about a year needs one update to keep running.
