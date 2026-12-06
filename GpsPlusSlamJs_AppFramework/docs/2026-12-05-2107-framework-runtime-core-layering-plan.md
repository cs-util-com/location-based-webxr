# AppFramework runtime core: one direction between `ar/`, `state/`, `visualization/` and `composition/`

All paths are relative to `GpsPlusSlamJs_AppFramework/src/` unless they name another package. Line numbers are at `origin2/main` 4248e8d03.

## 1. The problem

### In plain words

The four folders that make up the framework's runtime (`ar/`, `state/`, `visualization/`, `composition/`) import each other in both directions. No folder is "below" another, so a change in any of them can break code in the others, and nothing in the gate notices a new cross-folder import, because `check:cycles` (dpdm) only sees cycles between files, not between folders.

### The edges today (production files only, tests and benches left out)

- `ar/` imports `state/` from 7 files:
  - `ar/webxr-session.ts:34-46` (the tracking slice: action creators and selectors)
  - `ar/ar-parent-target.ts:35-42` (`app-selectors`, `gps-extent-tracker`, the `SubscribableStore` type)
  - `ar/ar-space-correction-registry.ts:30-36`, `ar/relocalization-feed.ts:28-31` (the `arSpaceCorrection` slice)
  - `ar/revisit-correction-feed.ts:47-51` (`odometry-frame-slice`, `diagnostics-action`)
  - `ar/revisit-correction-registry.ts:46-49` (`odometry-frame-slice`)
  - `ar/ar-content-watcher.ts:27` (a type only)
- `state/` imports `ar/` from 3 files:
  - `state/ar-space-correction-slice.ts:25-31` (the correction math in `ar/ar-space-correction.ts`, the `Pose` type)
  - `state/ar-space-world.ts:18`
  - `state/qr-detected-slice.ts:35-69` (the QR pose, size and aggregation algorithms)
- `ar/` imports `visualization/` from 5 files:
  - `ar/camera-blit-capture.ts:21` (`three-dispose`)
  - `ar/hit-test-reticle-driver.ts:31-35` (`hit-test-reticle`)
  - `ar/qr/qr-geo-pose-minting.ts:22` (`frame-conversions`)
  - `ar/replay-scene.ts:34-42` (`camera-follower`, `gps-compass-cubes`, `css3d-renderer-manager`)
  - `ar/webxr-session.ts:92-95` (`css3d-renderer-manager`)
- `visualization/` imports `ar/` from 11 files (frame loop, session disposers, scene node names, anchors, occupancy types, the WebXR basis, the live session). This is the natural direction and stays.
- `visualization/` imports `state/` from 1 file: `visualization/ar-world-group-alignment.ts:28` (the `SubscribableStore` type).
- `state/` imports `visualization/` from 1 file: `state/replay-occupancy-subscriber.ts:26` (the `ViewerPose` type).
- `state/` imports `composition/` from 3 files:
  - `state/index.ts:249-255` re-exports `wireStoreSubscribers` and its types from `composition/store-subscribers.ts`, which imports `visualization/map-data` (`composition/store-subscribers.ts:22`) and `state/` back. The `state` barrel therefore reaches `visualization/`, and `state` and `composition` form a folder cycle.
  - `state/replay-session.ts` and `state/store-subscribers.ts` are one-line re-exports of the `composition/` modules, kept so the old deep paths work.
- Action types are spelled out as string literals next to the slices that define them:
  - `'tracking/poseReceived'` at `state/tracking-quality.ts:1025` and `state/create-slam-app-store.ts:759`; `'tracking/poseLost'` and `'tracking/resetTracking'` at `state/tracking-quality.ts:1026-1027`.
  - `'arSpaceCorrection/relocalizationObserved'` at `state/segmenting-actions.ts:22`.
- The live AR session is a module singleton: `let activeSession` at `ar/webxr-session.ts:561`, read through `getScene()`, `getArWorldGroup()`, `getCamera()` and `getRenderer()` (`ar/webxr-session.ts:1527-1567`). `visualization/gps-event-markers.ts:18` imports `getScene` and `getArWorldGroup` from it for its default scene source (`gps-event-markers.ts:83`), and exports a singleton instance (`gps-event-markers.ts:434`). The README's first design principle says "No global singletons. Everything is created via factories and passed explicitly", which the code does not follow.

### What a developer observes today

- **Features are spread over two folders and change together.** Of the 424 commits since 2026-10-01 that touched `ar/`, `state/`, `visualization/` or `composition/`, 25 changed `ar/` and `state/` together and 28 changed `ar/` and `visualization/` together. The relocalization correction is one feature split across `ar/ar-space-correction.ts`, `state/ar-space-correction-slice.ts`, `state/ar-space-world.ts`, `ar/ar-space-correction-registry.ts`, `ar/relocalization-feed.ts` and `ar/ar-content-watcher.ts`.
- **Nothing stops a new cross-folder import.** The revisit correction feed and registry added two new `ar/` to `state/` edges in one change, and every gate stayed green.
- **Scenario 1: an export added to `state/` breaks the RecorderApp's tests through `ar/`.** `state/index.ts:257-264` records why `composition/replay-session` is not in the `state` barrel: it imports `visualization/gps-event-markers.ts`, which imports `ar/webxr-session.ts`, so barrelling it "would force every state-barrel importer to eagerly evaluate the heavy AR/scene stack", breaking RecorderApp tests that mock `gps-plus-slam-app-framework/ar/webxr-session` partially (13 RecorderApp test files mock that path). A developer who adds any export to the `state` barrel whose import closure reaches `visualization/gps-event-markers.ts` breaks tests in another package, for a reason that sits three folders away.
- **Scenario 2: a change in `visualization/` changes what `ar/` does.** `ar/replay-scene.ts` builds its scene from `visualization/camera-follower.ts`, `visualization/gps-compass-cubes.ts` and `visualization/css3d-renderer-manager.ts`. A change to the compass cubes (a new label font, a new dispose rule) changes the result of `initReplayScene`, which the `ar` barrel exports and `ar/replay-scene.test.ts` tests; the `ar/` tests break on a `visualization/` change.
- **Scenario 3: a rename in one slice silently disables a listener in another file.** If the tracking slice's actions were renamed, `ar/webxr-session.ts` would dispatch the new type (it imports the creators), while `state/tracking-quality.ts:1025-1027` keeps listening for the old literal and `state/create-slam-app-store.ts:759` keeps exempting the old literal from the serializable check. Typecheck stays green; the tracking-quality report stops updating and the 60-90 Hz pose action starts being walked by the dev-only check.
- **Scenario 4: the `state` barrel is in a folder cycle.** Any `import ... from 'gps-plus-slam-app-framework/state'` evaluates `composition/store-subscribers.ts` and `visualization/map-data.ts`. A change in `visualization/map-data.ts` that adds a runtime import (three.js, Leaflet) would make every importer of the store factory load it.

## 2. Target structure

### Which folder may import which

A folder may import only the folders listed for it, plus itself. Type-only imports count: a type import couples two folders as much as a value import does at compile time. The root `src/index.ts` may import every folder.

- `core/`: nothing (it re-exports `gps-plus-slam-js`).
- `types/`: `core/`.
- `licensing/`: `core/`.
- `utils/`: `core/`, `types/`.
- `geo/`: `utils/`, `core/`, `types/`.
- `sensors/`: `geo/`, `utils/`, `core/`, `types/`.
- `storage/`: `geo/`, `utils/`, `core/`, `types/`.
- `osm-bridge/`: `storage/`, `geo/`, `utils/`, `core/`, `types/`.
- `ar/`: `sensors/`, `geo/`, `utils/`, `core/`, `types/`. Never `state/`, `visualization/` or `composition/`.
  - `ar/` may define a Redux slice of its own data (reducer, action creators and selectors over its own key) when that slice imports nothing from `state/`. The core library already owns the `gpsData` slice the same way, and `state/` composes it.
- `state/`: `ar/`, `sensors/`, `storage/`, `geo/`, `utils/`, `core/`, `types/`. Never `visualization/` or `composition/`.
- `visualization/`: `ar/`, `geo/`, `utils/`, `core/`, `types/`. Never `state/` or `composition/`.
- `composition/`: every folder except `test-utils/`. It is the one place that binds the store to the scene, the session and the maps.
- `test-utils/`: every folder.

Every production edge that exists today outside this map, after the milestones below, is either removed or a file listed as a deprecated re-export shim (section 3, M1). The map is held by a repo-config test, because `check:cycles` cannot see folder cycles.

### The rule for each edge: move the smallest thing

- A pure leaf that a lower folder needs moves down (a type, a selector over the core library's state, a helper, a slice that imports nothing from `state/`).
- A module that reads or writes slices which combine several sources moves up to `composition/`.
- A module that reads no store and only uses a lower folder moves to the folder of what it draws or drives.

### Contracts, with their TypeScript shapes

- **The layer map**, as data in the guard test:

  ```js
  // tests/repo-config/framework-folder-layers.test.js
  const BASE = ['core', 'types'];
  const MAY_IMPORT = {
    core: [],
    types: ['core'],
    licensing: ['core'],
    utils: BASE,
    geo: [...BASE, 'utils'],
    sensors: [...BASE, 'utils', 'geo'],
    storage: [...BASE, 'utils', 'geo'],
    'osm-bridge': [...BASE, 'utils', 'geo', 'storage'],
    ar: [...BASE, 'utils', 'geo', 'sensors'],
    state: [...BASE, 'utils', 'geo', 'sensors', 'storage', 'ar'],
    visualization: [...BASE, 'utils', 'geo', 'ar'],
    composition: [
      ...BASE,
      'utils',
      'geo',
      'sensors',
      'storage',
      'osm-bridge',
      'ar',
      'state',
      'visualization',
      'licensing',
    ],
    'test-utils': '*',
  };
  ```

- **A deprecated re-export shim** is the only file allowed to break the map, and only when it is listed in the guard with the release that removes it. Its whole body:

  ```ts
  /**
   * @deprecated Moved to `gps-plus-slam-app-framework/visualization/replay-scene`.
   * This path is removed in the next breaking release.
   */
  export * from '../visualization/replay-scene.js';
  ```

- **The store an alignment target reads** (`ar/ar-parent-target.ts`), replacing the `SubscribableStore` import from `state/`. It is a narrower structural type, so every store that satisfies `SubscribableStore` today still satisfies it:

  ```ts
  import type { RootWithGpsData } from '../utils/gps-data-selectors.js';

  export interface ArParentTargetStore {
    getState(): RootWithGpsData & {
      readonly qrDetected?: { readonly frameEpoch?: unknown } | null;
    };
    subscribe?(listener: () => void): () => void;
  }

  export function createArParentTarget(
    store: ArParentTargetStore,
    options?: ArParentTargetOptions
  ): ArParentTarget;
  ```

  `ArWorldGroupAlignmentOptions.store` (`visualization/ar-world-group-alignment.ts`) takes `ArParentTargetStore` instead of `SubscribableStore`.

- **Selectors over the core library's state** (`utils/gps-data-selectors.ts`, new), the five property reads that today sit in `state/app-selectors.ts`, typed against the core library's root instead of `state/combined-root-state.ts`:

  ```ts
  import type {
    GpsPoint,
    LatLong,
    LibraryRootState,
    Matrix4,
    Quaternion,
    Vector3,
  } from '../core/index.js';

  export type RootWithGpsData = Pick<LibraryRootState, 'gpsData'>;

  export const selectAlignmentMatrix: (s: RootWithGpsData) => Matrix4 | null;
  export const selectGpsPositions: (s: RootWithGpsData) => readonly GpsPoint[];
  export const selectOdometryPositions: (
    s: RootWithGpsData
  ) => readonly Vector3[];
  export const selectOdometryRotations: (
    s: RootWithGpsData
  ) => readonly Quaternion[];
  export const selectZeroReference: (s: RootWithGpsData) => LatLong | null;
  ```

  `state/app-selectors.ts` re-exports them and keeps `selectFrameTilesInWebXR` (the one that maps and memoises).

- **The viewer pose** moves from `visualization/occupancy-cubes-visualizer.ts:76` to `types/ar-types.ts`, unchanged; the visualizer re-exports it:

  ```ts
  export interface ViewerPose {
    readonly cameraPos: readonly [number, number, number];
    readonly cameraRot?: readonly [number, number, number, number];
  }
  ```

- **The GPS marker scene source** keeps its shape (`visualization/gps-event-markers.ts:70`); only its default changes (M5):

  ```ts
  export interface GpsMarkerSceneSource {
    getScene: () => THREE.Scene | null;
    getArWorldGroup: () => THREE.Group | null;
  }
  ```

- **The action types stay a contract.** Recordings on disk hold `arSpaceCorrection/relocalizationObserved`, and other slices and apps match the `tracking/*` types, so the slice names and reducer keys do not change when a slice moves folder. Code that needs a type reads it from the creator (`poseReceived.type`), never a literal.

### Where each file goes

- Down into `ar/`:
  - `state/tracking-slice.ts` to `ar/tracking-slice.ts` (imports only RTK, the core library's types and `types/ar-types`).
  - `state/ar-space-correction-slice.ts` to `ar/ar-space-correction-slice.ts` (imports only RTK, `ar/ar-space-correction.ts`, `ar/qr/qr-pose.ts` and the logger).
  - `visualization/css3d-renderer-manager.ts` to `ar/css3d-renderer-manager.ts` (81 lines, imports only three's CSS3D addon; it is a renderer the session owns, like the WebGL renderer).
  - `visualization/frame-conversions.ts` to `ar/frame-conversions.ts`, beside `ar/nue-webxr-conversions.ts` (it imports three at run time, so it does not fit `utils/`).
  - `visualization/hit-test-reticle.ts` to `ar/hit-test-reticle.ts`, beside its driver (imports only three and `ar/webxr-nue-basis.ts`).
- Down into `utils/`:
  - `visualization/three-dispose.ts` to `utils/three-dispose.ts` (its only three import is `import type`, so `utils/` stays free of three at run time).
  - `state/gps-extent-tracker.ts` to `utils/gps-extent-tracker.ts`, beside `utils/alignment-maturity.ts`, which moved the same way earlier and left `state/alignment-maturity.ts` as a re-export.
  - The five property-read selectors of `state/app-selectors.ts` into `utils/gps-data-selectors.ts` (new file).
- Down into `types/`: `ViewerPose`.
- Up into `visualization/`: `ar/replay-scene.ts` to `visualization/replay-scene.ts` (a desktop scene with orbit controls and no WebXR; it reads no store).
- Up into `composition/`: `ar/revisit-correction-feed.ts` and `ar/revisit-correction-registry.ts` (they read `odometry-frame-slice`, which depends on `state/segmenting-actions.ts`, and the feed dispatches `recordDiagnostic`).
- Unchanged in place: `ar/webxr-session.ts` (its edges disappear because the tracking slice and the CSS3D manager move down), `ar/relocalization-feed.ts`, `ar/ar-space-correction-registry.ts`, `ar/ar-content-watcher.ts`, `ar/hit-test-reticle-driver.ts`, `ar/ar-parent-target.ts` (its store type narrows), `visualization/ar-world-group-alignment.ts` (its store type narrows), `state/qr-detected-slice.ts` (a `state/` to `ar/` edge is allowed), `state/odometry-frame-slice.ts`.

## 3. Milestones

Six milestones; the sixth waits for the next breaking release. Each milestone keeps `README.md` (the package spec), `CHANGELOG.md`, the sidecars of every touched file and `config/tsdown.config.ts` (every new deep path is a dist entry, held by `tests/repo-config/framework-deep-imports-are-built.test.js`) current in the same pull request. Lines touched lose any comment that cites a private document, a review or a plan step, per the Writing rules.

### M1: the folder-layer guard, and the two type-only edges

- **What it changes**
  - New `tests/repo-config/framework-folder-layers.test.js`. It reads every tracked production `.ts` file of `GpsPlusSlamJs_AppFramework/src/` (tests, property tests, benches and `test-utils/` left out), finds every relative specifier in `import ... from`, `import type ... from`, `export ... from`, `export * from` and `import(...)`, including imports that span lines, maps each to its folder, and checks it against `MAY_IMPORT`.
  - Two lists in the test, both only shrinking:
    - `KNOWN_VIOLATIONS`: today's edges outside the map, each as `file -> target`. Later milestones delete entries.
    - `DEPRECATED_SHIMS`: files allowed to point upward because they are pure re-exports tagged `@deprecated`, each with the release that removes it. M1 lists `state/replay-session.ts` and `state/store-subscribers.ts` and adds the `@deprecated` tag to both.
  - `ViewerPose` moves to `types/ar-types.ts`; `visualization/occupancy-cubes-visualizer.ts` re-exports it; `state/replay-occupancy-subscriber.ts` imports it from `types/`. The `state/` to `visualization/` edge disappears.
  - `state/index.ts` exports the `SubscribableStore` type from `./subscribe-to-selector.js` instead of through `composition/` (the `wireStoreSubscribers` re-export stays until M5).
  - README: a "Folder layers" subsection under "Project Structure" with the map in words.
- **Test first**
  - Before: the guard, written with a `KNOWN_VIOLATIONS` list that does not hold `state/replay-occupancy-subscriber.ts -> visualization/`, fails and names that edge. After the type move it passes.
  - Parser self-tests on inline fixtures: a multi-line import, `import type`, `export * from`, a dynamic `import()`, a specifier inside a comment or a string that must not count, `../../` from `ar/qr/`.
  - Ratchet tests: an entry of `KNOWN_VIOLATIONS` whose edge no longer exists fails (so each milestone must delete what it fixed); a file in `DEPRECATED_SHIMS` that holds anything but `export ... from` lines and a `@deprecated` comment fails.
- **Risk:** low. A regex parser can miss an import form; the fixtures pin the forms the package uses, and a miss only lets an edge through, it breaks nothing.
- **Compatibility:** no public name moves. `ViewerPose` is still exported from `visualization/occupancy-cubes-visualizer` and the `visualization` barrel.

### M2: `ar/` stops importing `visualization/`, by moving four leaves down

- **What it changes**
  - `visualization/three-dispose.ts` to `utils/`, `visualization/frame-conversions.ts`, `visualization/css3d-renderer-manager.ts` and `visualization/hit-test-reticle.ts` to `ar/`, each with its sidecar and tests (`frame-conversions` has a property test too).
  - The old `visualization/<name>.ts` paths stay as one-line re-exports tagged `@deprecated`. They point downward, so the guard accepts them without a list entry.
  - The `visualization` barrel re-exports the same names from their new homes (a downward re-export; the barrel's public surface is unchanged).
  - In-repo consumers switch to the new paths: `visualization/three-dispose` in OsmDemo (3 files), TourViewer (5) and WayfindingHudDemo (1). The other three files have no deep consumer.
  - `KNOWN_VIOLATIONS` loses the entries of `ar/camera-blit-capture.ts`, `ar/qr/qr-geo-pose-minting.ts`, `ar/hit-test-reticle-driver.ts` and the CSS3D line of `ar/webxr-session.ts`.
  - New repo-config check (in the M1 test file or its own): no tracked file outside the framework imports, or names in `vi.mock`, a framework path whose file is tagged `@deprecated`. The shims are for consumers outside this repository only.
- **Test first**
  - Delete the four `KNOWN_VIOLATIONS` entries first: the guard fails and names them. After the moves it passes.
  - The deprecated-path check fails on the nine consumer files until they are switched.
  - One identity test per shim: `expect(old.disposeObject3D).toBe(moved.disposeObject3D)`, so the old path can never become a copy.
  - The moved unit and property tests pass unchanged; `framework-deep-imports-are-built` fails until the new paths are dist entries.
- **Risk:** low. Moved modules carry no state. `ar/replay-scene.test.ts:72` mocks `../visualization/css3d-renderer-manager.js`; the mock must follow the module, or the real renderer runs in jsdom (a loud failure, not a silent one).
- **Compatibility:** non-breaking. Old deep paths are deprecated re-exports; the barrels are unchanged.

### M3: the replay scene moves up into `visualization/`

- **What it changes**
  - `ar/replay-scene.ts` to `visualization/replay-scene.ts`, with its sidecar and test.
  - `ar/replay-scene.ts` stays as a deprecated re-export, and the `ar` barrel keeps re-exporting `initReplayScene` and its siblings from the new path. Both point upward, so both go into `DEPRECATED_SHIMS` (the `ar/index.ts` entry is limited to the replay-scene names).
  - `composition/replay-session.ts` imports the new path; `composition/replay-session.test.ts:24` mocks the new path.
  - The RecorderApp switches its one production import (`src/replay/replay-handlers.ts`) and its nine test files that mock or import `ar/replay-scene` to `visualization/replay-scene`.
  - The root barrel `src/index.ts` exports the replay names from `visualization/` directly.
  - `KNOWN_VIOLATIONS` loses the three `ar/replay-scene.ts` entries. After M3 no `ar/` file imports `visualization/`.
- **Test first**
  - Delete the replay-scene entries: the guard fails. After the move it passes.
  - The deprecated-path check fails on the ten RecorderApp files until they are switched.
  - The RecorderApp's replay wiring tests (`main.replay-wiring.test.ts`, `replay/replay-mode.test.ts`) are the proof that the mocks moved with the module: a mock left on the old path would no longer intercept `composition/replay-session.ts`'s import, and the real WebGL scene would start in jsdom.
- **Risk:** medium.
  - The mock-miss above is the main one. A `vi.mock` of a re-export path intercepts only code that imports that path, never framework code that imports the real module.
  - Desktop replay is a browser feature: this pull request needs the browser run of the RecorderApp's replay specs, not only the fast gate.
- **Compatibility:** non-breaking. `…/ar/replay-scene` and the `ar` barrel names keep working as deprecated re-exports; `…/visualization/replay-scene` is a new deep path.

### M4: `ar/` and `visualization/` stop importing `state/` (the leaves move down)

- **What it changes**
  - `state/tracking-slice.ts` to `ar/tracking-slice.ts`, and `state/ar-space-correction-slice.ts` to `ar/ar-space-correction-slice.ts`, each with sidecar, unit and property tests (the correction slice's import-closure test, which pins that the slice never reaches the GPS alignment, moves with it). Slice names and reducer keys are unchanged.
  - The old `state/` paths stay as deprecated re-exports (downward, accepted by the guard). Framework files import the new paths: `ar/webxr-session.ts`, `ar/ar-space-correction-registry.ts`, `ar/relocalization-feed.ts`, `ar/ar-content-watcher.ts`, and in `state/`: `create-slam-app-store.ts`, `index.ts`, `odometry-frame-slice.ts`, `qr-detected-slice.ts`, `tracking-quality.ts`, `ar-space-world.ts`.
  - The literals go: `state/tracking-quality.ts:1025-1027` and `state/create-slam-app-store.ts:759` read `poseReceived.type`, `poseLost.type`, `resetTracking.type`; `state/segmenting-actions.ts:22` reads `relocalizationObserved.type`.
  - `state/gps-extent-tracker.ts` to `utils/gps-extent-tracker.ts` (deprecated re-export left in `state/`).
  - New `utils/gps-data-selectors.ts` with the five property-read selectors; `state/app-selectors.ts` re-exports them (its deep path stays valid and is not deprecated).
  - `ar/ar-parent-target.ts` takes `ArParentTargetStore` and imports from `utils/`; `visualization/ar-world-group-alignment.ts` takes the same type.
  - In-repo consumers switch away from the deprecated `state/` paths: RecorderApp (about 8 files, mostly tests importing `poseReceived`, `originReset`, `relocalizationObserved` and slice state types) and TourViewer (about 4 files: `state/ar-space-correction-slice`, `state/gps-extent-tracker`). Each switches to the `state` barrel where it exports the name, else to the new deep path.
  - `KNOWN_VIOLATIONS` loses every `ar/` to `state/` entry except the two revisit files, and the `visualization/` to `state/` entry.
- **Test first**
  - Delete the entries first: the guard fails and names them. After the moves it passes.
  - A golden test, written before any move and passing before and after: the `.type` of every moved action creator equals its string today (`'tracking/poseReceived'`, `'tracking/poseLost'`, `'tracking/originReset'`, `'tracking/resetTracking'`, `'tracking/clearLastRestartedPayload'`, `'arSpaceCorrection/relocalizationObserved'`), and the store factory's built-in persisted prefixes (`create-slam-app-store.ts:84-95`) still hold `arSpaceCorrection` and still do not hold `tracking`. Recordings on disk hold `arSpaceCorrection/relocalizationObserved`; the tracking types are matched by `state/odometry-frame-slice.ts`, `state/tracking-quality.ts` and app code.
  - Type-level tests in `ar-world-group-alignment.test.ts`: a `SlamAppStore` and a `SubscribableStore` are both assignable to `ArWorldGroupAlignmentOptions['store']`; in `gps-data-selectors.test.ts`: `Pick<CombinedRootState, 'gpsData'>` is assignable to `RootWithGpsData`.
  - The moved unit and property tests pass unchanged; `ar/ar-parent-target.build.test.ts` still finds the development-only readers gone from a production bundle.
- **Risk:** medium.
  - The action types are an on-disk contract; the golden test holds them.
  - The narrower store type must accept every app's store: AnchorStarter, MinimalExample, OsmDemo and TourViewer pass theirs to `enableArWorldGroupAlignment`; their typecheck in the gate is the check.
  - Six apps pass `callbacks.tracking.store` to `initAR` (AnchorStarter `src/main.ts:616`, OsmDemo `src/ar-mode.ts:650`, PhysicsDemo `src/ar-mode.ts:126`, RecorderApp `src/main.ts:1485`, TourViewer `src/ar-mode.ts:227`, WayfindingHudDemo `src/ar-mode.ts:103`). This milestone leaves that API untouched; that is the reason the slice moves down instead of the dispatch moving up.
  - Size: about 65 files. If it passes 100 with sidecars, split it at the seam "slices and literals" / "selectors, extent tracker and parent target".
- **Compatibility:** non-breaking. Every barrel name stays; old deep paths are deprecated re-exports.

### M5: the revisit pair moves up, and the last upward edges close

- **What it changes**
  - `ar/revisit-correction-feed.ts` and `ar/revisit-correction-registry.ts` to `composition/`, with sidecars and their five test files (`revisit-correction-feed.frames.test.ts` mocks the core library's client and moves unchanged). The RecorderApp's `src/ar/wire-revisit-correction.ts` and its test switch paths.
  - `visualization/gps-event-markers.ts` stops importing `ar/webxr-session.ts`: the default scene source becomes "no scene" (`getScene` and `getArWorldGroup` return `null`), and a visualizer asked to add a marker with no scene logs one warning per instance. The RecorderApp already sets the source for its live session (`src/ar/wire-ar-scene.ts:184`) and for replay (`composition/replay-session.ts:284`).
  - A second rule in the guard: outside `ar/`, no framework file imports `ar/webxr-session`. The live session's getters are application API; framework code outside `ar/` takes scene handles as arguments.
  - `state/index.ts:249-255`: `wireStoreSubscribers` and its types are tagged `@deprecated` in the barrel and listed in `DEPRECATED_SHIMS` (default; see open question 3). The root `src/index.ts` takes them from `composition/` directly.
  - In-repo consumers of the deprecated `state/replay-session` and `state/store-subscribers` paths switch to `composition/`: PhysicsDemo (5 files) and RecorderApp (about 5 files).
  - README: the first design principle is rewritten to what the code does: one live AR session per page, held by `ar/` (WebXR runs one immersive session at a time) and reached by apps through the getters; no framework module outside `ar/` reads it.
- **Test first**
  - Delete the two revisit entries: the guard fails; after the move it passes.
  - The new `webxr-session` rule fails on `visualization/gps-event-markers.ts:18` before the change.
  - A module-graph test in `gps-event-markers.test.ts`: with `../ar/webxr-session` mocked to throw on evaluation, importing `gps-event-markers` succeeds. It fails before the change. The file's existing `vi.mock('../ar/webxr-session')` (`gps-event-markers.test.ts:18`) and the one in `composition/replay-session.test.ts:43` become unnecessary and are removed.
  - A unit test: without a scene source, `addGpsEvent` builds no mesh and warns once.
- **Risk:** medium.
  - The marker default is a silent behaviour change for an outside app that relied on it; the one-time warning makes it visible.
  - The revisit feed runs only on a phone with a worker; its unit tests, which move unchanged, are the only gate.
- **Compatibility:** breaking, named as such in the CHANGELOG:
  - `…/ar/revisit-correction-feed` and `…/ar/revisit-correction-registry` move to `…/composition/` with no re-export. Both are deep entries the CHANGELOG labels experimental, and the README states that deep paths may move in a minor release. An upward re-export would recreate the edge this milestone removes.
  - `gpsEventVisualizer` no longer draws into the live session unless `setSceneSource` points it there.

### M6: remove the deprecated re-exports (at the next breaking release)

- **What it changes:** deletes every file and barrel line tagged `@deprecated` by M1 to M5 (about 14 files: the shims in `state/` and `visualization/`, `ar/replay-scene.ts`, the replay names in `ar/index.ts`, `wireStoreSubscribers` in `state/index.ts`). `DEPRECATED_SHIMS` becomes empty.
- **Test first:** a test that asserts `DEPRECATED_SHIMS` and `KNOWN_VIOLATIONS` are empty fails before and passes after; the deprecated-path check already guarantees no in-repo importer is left.
- **Risk:** low inside the repository (the check proves no importer remains); outside it, a consumer on a removed path fails at import, which is the point of the breaking release.
- **Compatibility:** breaking, listed path by path in the CHANGELOG.

## 4. What consumers see

- The apps link the framework source through the workspace, so each milestone updates their imports in the same pull request and no app waits for a published version.
- By app:
  - RecorderApp: M3 (ten files, `ar/replay-scene`), M4 (about eight files, slice paths), M5 (the revisit wiring, about five files on `state/store-subscribers`). No runtime change except through the framework.
  - TourViewer: M2 (five files, `three-dispose`), M4 (about four files). Its `initAR` and `enableArWorldGroupAlignment` calls are unchanged.
  - OsmDemo: M2 (three files). WayfindingHudDemo: M2 (one file). PhysicsDemo: M5 (five files, `state/replay-session`).
  - AnchorStarter, MinimalExample, QrTrackingDemo: no import changes; they use the barrels, `ar/webxr-session`, `ar/xr-frame-loop` and `ar/hit-test-reticle-driver`, which stay.
- For npm consumers of `gps-plus-slam-app-framework`:
  - M1 to M4 are non-breaking: new deep paths, old ones deprecated.
  - M5 carries two named breaking changes; M6 removes the deprecated paths.
  - A new framework version is needed once, after M5, carrying M1 to M5 (the Unreleased section already holds one breaking change). Whether it is numbered as a minor with a "this minor carries breaking changes" note (the precedent of 1.22.0 and 1.31.0) or as 2.0.0 is open question 1. M6 ships in a later breaking release.

## 5. Alternatives considered

- **Do nothing.**
  - For: no churn; `check:cycles` is green; no user-facing bug comes from the folder edges today; the existing comments explain each edge.
  - Against: nothing stops the next edge (two were added in one change recently); 25 and 28 of 424 recent commits crossed `ar/`-`state/` and `ar/`-`visualization/`; Scenario 1 is already paid for in `state/index.ts:257-264` and in 13 RecorderApp test files that mock the session module; the README's first design principle is false.
  - Decides: the cost of the guard alone (M1) is small, and it is the only way to stop growth.
- **`ar/` emits plain typed events and `composition/` dispatches** (keep every slice in `state/`, move the tracking dispatch, the correction registries and feeds, the replay scene and the reticle driver up). The event shapes it would need:

  ```ts
  interface ArTrackingEvents {
    onPose(
      pose: ARPose | null,
      sensorOrientation: DeviceOrientation | null
    ): void;
    onOriginReset(transform: ResetTransformData | null | undefined): void;
    onSessionStart(): void;
    onSessionEnd(): void;
  }
  interface RelocalizationEvents {
    onObservation(observation: RelocalizationJump): boolean;
  }
  ```

  - For: `ar/` holds no Redux code at all and its tests need no store.
  - Against:
    - `initAR`'s `callbacks.tracking.store` is used by six apps. Keeping it means `ar/` still dispatches into a store, which needs either the action creators (the same edge) or literal action types (the duplicated-literal defect of Scenario 3). Dropping it breaks six apps.
    - A second `initAR` in `composition/` beside the one in `ar/webxr-session` would let an app that imports the `ar/` one with `callbacks.tracking` silently lose tracking.
    - Each feature would spread over three folders (math and events in `ar/`, slice in `state/`, bridge in `composition/`), which raises the co-change this plan is meant to lower.
    - The replay scene and the reticle driver read no store, so `composition/` is the wrong home for them.
  - Decides: the six `initAR` call sites. The plan keeps the event approach for nothing; it applies "move up" only where a module combines several slices (the revisit pair).

- **Pass the CSS3D manager into `initAR`** instead of moving `css3d-renderer-manager.ts` into `ar/`.
  - For: the session could render any overlay an app hands it.
  - Against: an `initAR` API change for one isolation flag, and every app that sets the flag must build the manager itself; moving an 81-line file with one three import is non-breaking.
- **Move the reticle driver up instead of the reticle mesh down.**
  - For: `ar/` keeps no mesh-building code.
  - Against: the driver's deep path is imported by AnchorStarter, TourViewer and WayfindingHudDemo and mocked by WayfindingHudDemo's tests; it would need an upward shim. The mesh has no deep consumer and already depends on `ar/webxr-nue-basis.ts`.
- **Let `visualization/` import `state/`** (order `ar` < `state` < `visualization` < `composition`).
  - For: `enableArWorldGroupAlignment` and `createArParentTarget` need no store type change.
  - Against: it removes the reason `composition/` exists, and every view could start reading the store.
- **Move `enableArWorldGroupAlignment` and `createArParentTarget` up into `composition/`.**
  - For: every store binding in one folder.
  - Against: `enableArWorldGroupAlignment` is a `visualization` barrel name used by AnchorStarter, MinimalExample, OsmDemo and TourViewer; keeping it compatible needs an upward barrel shim. Its store reads are pure property reads, which move down for free.
- **Use dependency-cruiser or an ESLint boundaries plugin** instead of a hand-written repo-config test.
  - For: a maintained resolver, TypeScript path handling, editor feedback.
  - Against: a new dev dependency; the repository already holds its structural rules as repo-config tests, and the hand-written check is about 150 lines.
- **Split `ar/` into sub-folders** (session, capture, QR, correction, tour format). About 25 `ar/tour-*` modules define the tour file format and import nothing from `state/` or `visualization/`, so the guard does not flag them, but they make `ar/` mean two things. Out of scope here; a candidate for a later plan.

## 6. Open questions for the reviewer

1. The release after M5: a minor with a breaking-changes note, as 1.22.0 and 1.31.0 were, or 2.0.0?
2. The revisit pair (M5): move with no re-export (default, both are experimental deep entries), or keep upward re-exports listed in `DEPRECATED_SHIMS` until M6?
3. `wireStoreSubscribers` in the `state` barrel: deprecate and keep until M6 (default, no npm consumer breaks now), or remove in M5 and break the barrel at once? No in-repo consumer imports it from the barrel.
4. The GPS marker default (M5): "no scene" plus a one-time warning (default), or keep a live default through a small `ar/` module that exposes the session's scene graph without the session module? The second keeps outside apps working and adds a second place that holds session state, against `ar/webxr-session.ts`'s rule that one handle holds all of it.
5. Downward re-exports (`state/tracking-slice`, `visualization/three-dispose` and the others): remove them in M6 with the upward ones, or keep them as permanent old paths since they break no layer rule?
6. `utils/three-dispose.ts` brings a type-only three import into `utils/`. Acceptable, or should `utils/` stay free of three entirely (then the file goes to `ar/`)?
7. Is a slice inside `ar/` acceptable as a rule ("`ar/` may own a slice of its own data that imports nothing from `state/`"), or should `ar/` hold no Redux code, accepting the `initAR` break of the events alternative?
8. Should the `ar/tour-*` format modules get their own folder in a follow-up plan?

## 7. Size estimate

Counts include sidecars and moved tests; a moved file counts once and diffs as a rename.

- M1: about 10 files; +350 / -20 lines (the guard and its fixtures are most of it).
- M2: about 50 files; +300 / -120 lines (four moves with tests, eight shim files, nine consumer files).
- M3: about 22 files; +120 / -90 lines.
- M4: about 65 files; +450 / -250 lines (two slice moves with tests, one helper move, one new selector file, type tests, about twelve consumer files).
- M5: about 25 files; +200 / -120 lines.
- M6: about 16 files; +10 / -250 lines.
- Total: about 190 file touches over six pull requests, net about +1 400 / -850 lines before M6 and +1 400 / -1 100 after it. No milestone is planned above about 65 files; M4 is the one to split if sidecars push it past 100.

## Related plans

Four plans that each remove one coupling between packages or folders, written together:

- [Recording format: one owner for the action stream and its time - plan](2026-12-05-2107-recording-format-owner-plan.md)
- [Site origin and the printed-QR launch route: refactoring plan](2026-12-05-2107-site-origin-and-qr-route-plan.md)
- [Design system labs: import other packages by name, and check every lab import](../../GpsPlusSlamJs_DesignSystem/docs/2026-12-05-2107-design-system-labs-public-imports-plan.md)
- [Recorder review step, and the editor blocks it needs: the plan that builds on these four](../../GpsPlusSlamJs_EditorKit/docs/2026-12-06-0752-recorder-review-editor-blocks-plan.md)
