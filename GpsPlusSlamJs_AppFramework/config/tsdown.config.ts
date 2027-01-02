import { defineConfig } from 'tsdown';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(__dirname, '..');

// Explicit per-file entry list. The package's `exports` field in package.json
// advertises wildcard subpaths (e.g. `./utils/*` -> `./dist/utils/*.js`) for every
// public subdirectory, so tsdown must emit a per-file artifact for each public
// `.ts` source file.
// The list is intentionally explicit (not a glob) so that adding a new public
// subpath is a deliberate PR-visible change. Keep this list in sync with
// package.json `exports` and with `src/`.
const entryFiles = [
  // Root barrel
  'src/index.ts',

  // ar/
  'src/ar/index.ts',
  'src/ar/ar-crash-isolation.ts',
  // Subtree visibility predicate for content anchors - deep-imported by the
  // anchor layer's consumers, so it must be built per-file.
  'src/ar/anchor-visibility.ts',
  // Content anchors that re-place only out of view - deep-imported by apps.
  'src/ar/deferred-anchors.ts',
  // The deferred anchors' field-test switch parsers - deep-imported by the
  // Tour Viewer, which reads them behind `?debug=1` in every build.
  'src/ar/ar-parent-target.ts',
  // AR-space content correction: pure math, the registry that bakes each
  // relocalization jump into tracked objects, the `arContent` watcher that
  // tracks app content automatically, the feed that records each jump from
  // the XR frame loop, and the one-committer claim -
  // deep-imported by apps.
  'src/ar/ar-space-correction.ts',
  'src/ar/ar-space-correction-registry.ts',
  'src/ar/ar-content-watcher.ts',
  'src/ar/relocalization-feed.ts',
  'src/ar/pose-committer.ts',
  // Revisit correction: the feed that runs the correction worker for a
  // session and the registry that re-places placed content - deep-imported
  // by apps.
  'src/ar/revisit-correction-feed.ts',
  'src/ar/revisit-worker.ts',
  'src/ar/revisit-correction-registry.ts',
  // Photo poses: the page's request and the worker's entry, apart so that the
  // calculation is in the worker only - deep-imported by apps.
  'src/ar/photo-poses.ts',
  'src/ar/photo-poses-worker.ts',
  // The file of a recording's zip that keeps them - deep-imported by apps.
  'src/ar/photo-positions-file.ts',
  // One piece's calculation and the lens it is made with - deep-imported by
  // apps.
  'src/ar/photo-poses-piece.ts',
  'src/ar/walk-lens.ts',
  // Which photos of a recording are used, and the rule that cuts the walk
  // into the pieces they are calculated in - deep-imported by apps.
  'src/ar/walk-captures.ts',
  'src/ar/walk-window-settings.ts',
  'src/ar/walk-windows.ts',
  // Shared scene-graph builder for live AR and replay. Both `webxr-session.ts`
  // and `replay-scene.ts` (themselves dist entries) import it, and the `./ar/*`
  // exports wildcard advertises the subpath, so it must be built per-file.
  'src/ar/ar-scene-hierarchy.ts',
  // The nearby-targets kernel, its position source and the tracker capture
  // gate on top: which trackable targets are near enough to search for, and
  // which camera frames a tracker wants - deep-imported by apps.
  'src/ar/targets/nearby-targets.ts',
  'src/ar/targets/nearby-position.ts',
  'src/ar/targets/tracker-capture-gate.ts',
  'src/ar/bresenham3d.ts',
  // Packed integer cell keys - deep-imported by the Tour Viewer's splat
  // ownership grid, so it must be built per-file.
  'src/ar/cell-key.ts',
  'src/ar/camera-blit-capture.ts',
  'src/ar/captured-camera-frame.ts',
  'src/ar/capability-checker.ts',
  'src/ar/capture-failure-tracker.ts',
  // Motion-filter config types + defaults — deep-imported by the recorder's
  // recording-options catalog (G-1 move); the `./ar/*` exports wildcard
  // advertises this subpath, so it must be built per-file.
  'src/ar/capture-motion-gate.ts',
  'src/ar/chromium-camera-access-workaround.ts',
  'src/ar/depth-grid-lookup.ts',
  'src/ar/depth-sampler.ts',
  // Live CPU-depth occluder — deep-importable (`./ar/*` wildcard), consumed by
  // the recorder's live-occlusion wiring, so it must be built per-file.
  'src/ar/depth-occluder.ts',
  'src/ar/depth-unprojection.ts',
  // Pure column-histogram + plane-fit floor estimator over the occupancy
  // grid — deep-importable via the `./ar/*` wildcard, so it must be built
  // per-file (a missing entry breaks Vite resolution at runtime).
  'src/ar/floor-estimator.ts',
  // Production elevation-offset estimator (slew-limited weighted median +
  // CUSUM freeze layer over baseline-free floor-vs-terrain deltas) — deep-
  // importable via the `./ar/*` wildcard, so it must be built per-file (a
  // missing entry breaks Vite resolution at runtime).
  'src/ar/elevation-offset-estimator.ts',
  'src/ar/occupancy-grid.ts',
  // Photos per surface cell; a consumer that draws them deep-imports it.
  'src/ar/view-coverage.ts',
  // Pure voxel→surface mesher — deep-importable (the `./ar/*` wildcard
  // advertises this subpath), so it must be built per-file.
  'src/ar/occupancy-mesher.ts',
  // Occluder Web Worker protocol (runs `meshOccupiedCells` off-thread); the
  // recorder's worker shell deep-imports it, so it must be a dist entry.
  'src/ar/occlusion-mesh-worker.ts',
  'src/ar/enable-gps-ar.ts',
  // `tour.json` schema and archive convention - deep-imported by the Tour
  // Viewer via the `./ar/*` wildcard, so per-file.
  'src/ar/tour-manifest.ts',
  // The tour details' checks, deep-imported by the Tour Viewer's
  // editor and visitor page.
  'src/ar/tour-details.ts',
  'src/ar/tour-archive.ts',
  // The tour media allowlist, deep-imported the same way.
  'src/ar/tour-media.ts',
  // The v2 game content, the signed manifest and its signature, deep-imported
  // by the Tour Viewer the same way.
  'src/ar/tour-stations.ts',
  // A block's local pose and the station frame, deep-imported by the Tour
  // Viewer the same way.
  'src/ar/tour-items.ts',
  'src/ar/tour-kinds.ts',
  // A short text's look fields, read by the Tour Viewer's sign and hint.
  'src/ar/tour-short-text.ts',
  'src/ar/tour-station-pose.ts',
  // A plain folder's pose composed and taken apart, for an editor that
  // writes folders back.
  'src/ar/tour-folder-pose.ts',
  // Version 4's media assets, station blocks and the story that shows
  // them, deep-imported by the Tour Viewer the same way.
  'src/ar/tour-assets.ts',
  // The field checks every reader of tour.json shares (the CHANGELOG
  // names it a new module), deep-imported the same way.
  'src/ar/tour-fields.ts',
  'src/ar/tour-block-read.ts',
  'src/ar/tour-blocks.ts',
  'src/ar/tour-body-assets.ts',
  'src/ar/tour-story.ts',
  'src/ar/tour-characters.ts',
  'src/ar/tour-signed-manifest.ts',
  'src/ar/tour-signature.ts',
  'src/ar/tour-integrity.ts',
  // The station text's Markdown subset, its plain text and that text's
  // hash, deep-imported by the Tour Viewer the same way.
  'src/ar/tour-markdown.ts',
  // A narrated text's read-along timing entry, deep-imported by the Tour
  // Viewer the same way.
  'src/ar/tour-timing.ts',
  'src/ar/frame-loop.ts',
  // Shared hit-test reticle driver (2026-07-18 promotion of the three
  // app-local copies) — deep-imported by consumer apps via the `./ar/*`
  // wildcard, so it must be a per-file dist entry.
  'src/ar/hit-test-reticle-driver.ts',
  'src/ar/mesh-surface.ts',
  // Grid, mesh and depth feed as one unit - deep-imported by apps.
  'src/ar/environment-mesh.ts',
  'src/ar/mesh-neighbourhood-normal.ts',
  'src/ar/surface-smoothing.ts',
  // WebXR select taps with their target ray - a deep-import subpath the
  // CHANGELOG advertises, so a per-file dist entry.
  'src/ar/xr-select-listener.ts',
  'src/ar/image-capture.ts',
  // Pure blur/blackness metrics + verdict policy — deep-imported by the
  // recorder's image-quality.worker.ts (NOT via the `/ar` barrel). The `./ar/*`
  // exports wildcard advertises this subpath, so it must be built per-file.
  'src/ar/image-quality.ts',
  'src/ar/replay-scene.ts',
  'src/ar/scene-node-names.ts',
  // The recorder ties its sun-check HUD to the session's end with it.
  'src/ar/session-disposers.ts',
  'src/ar/sun-check.ts',
  'src/ar/sun-check-geometry.ts',
  'src/ar/sun-marker.ts',
  // Curated re-export of the library's NUE↔WebXR conversions, so consumer apps
  // (the recorder's replay path) reach them without a direct gps-plus-slam-js
  // dependency. Deep-imported via the `./ar/*` wildcard → per-file entry.
  'src/ar/nue-webxr-conversions.ts',
  'src/ar/webxr-nue-basis.ts',
  'src/ar/webxr-session.ts',
  // Re-exports the probe from sensors/ (below), so the published
  // `./ar/webxr-support-probe` path keeps working.
  'src/ar/webxr-support-probe.ts',
  'src/ar/xr-camera-texture.ts',
  'src/ar/xr-error-handler.ts',
  'src/ar/xr-frame-loop.ts',

  // ar/qr/ (QR cluster — sub-barrel + per-file entries)
  'src/ar/qr/index.ts',
  // QR detection + derive-on-read + debug viz — deep-imported by the recorder's
  // live-QR modules (NOT via the `/ar` barrel, which eagerly pulls
  // permission-checker into partially-mocked wiring tests). The `./ar/*` exports
  // wildcard matches multi-segment subpaths, so `./ar/qr/<file>` is already
  // advertised and each must be built per-file.
  'src/ar/qr/planar-pnp.ts',
  'src/ar/qr/qr-capture-cadence.ts',
  'src/ar/qr/qr-debug-view.ts',
  'src/ar/qr/qr-derived-pose.ts',
  'src/ar/qr/qr-detection-controller.ts',
  'src/ar/qr/qr-frontend.ts',
  'src/ar/qr/qr-pose.ts',
  'src/ar/qr/qr-size-depth-context.ts',
  'src/ar/qr/qr-size-measurer.ts',
  // EXPERIMENTAL burst photo merge - deep-imported by the recorder's burst
  // photo lab page only.
  'src/ar/experimental-burst-photo/burst-denoise.ts',
  'src/ar/experimental-burst-photo/burst-homography.ts',
  'src/ar/experimental-burst-photo/burst-image.ts',
  'src/ar/experimental-burst-photo/burst-pipeline.ts',
  'src/ar/experimental-burst-photo/burst-pose-seed.ts',
  'src/ar/experimental-burst-photo/burst-quality.ts',
  'src/ar/experimental-burst-photo/burst-robust-pipeline.ts',
  'src/ar/experimental-burst-photo/burst-transform.ts',

  // core/ (curated re-export of gps-plus-slam-js for app consumers)
  'src/core/index.ts',

  // licensing/
  'src/licensing/index.ts',

  // weather/ - reached through its barrel only (no wildcard export)
  'src/weather/index.ts',

  // geo/
  // osm-bridge/ — wires the optional osm-h3 peer to OPFS
  'src/osm-bridge/index.ts',
  'src/osm-bridge/opfs-osm-blob-store.ts',
  'src/osm-bridge/open-osm-store.ts',

  'src/geo/index.ts',
  'src/geo/h3-proximity.ts',
  // The distance alone, for a page that must not load h3-js.
  'src/geo/approx-distance.ts',
  // The real sun, deep-imported by OsmDemo's sun clock via `./geo/*`; kept out
  // of the geo barrel (it feeds the root export).
  'src/geo/solar-position.ts',

  // sensors/
  'src/sensors/index.ts',
  'src/sensors/gps.ts',
  'src/sensors/gps-error-handler.ts',
  'src/sensors/permission-checker.ts',
  // The prompt-free Permissions-API query, loaded by the globe lab's locate
  // pin; built so the typed Globe package can import it through `./sensors/*`.
  'src/sensors/permission-state.ts',
  'src/sensors/absolute-orientation.ts',
  // The timeout-guarded immersive-ar probe, deep-imported by the demos.
  'src/sensors/webxr-support-probe.ts',

  // state/
  'src/state/index.ts',
  // Shared AR session-end STATE teardown (shared-helper unification, 2026-08-26)
  // — deep-importable via the ./state/* wildcard → per-file entry.
  'src/state/ar-session-teardown.ts',
  'src/state/app-selectors.ts',
  'src/state/ar-space-correction-slice.ts',
  'src/state/ar-space-world.ts',
  'src/state/combined-root-state.ts',
  'src/state/create-slam-app-store.ts',
  'src/state/odometry-frame-slice.ts',
  'src/state/persistence-middleware.ts',
  'src/state/recording-slice.ts',
  // Lengths and areas measured with rays: the slice, the view worked out from
  // it, and the reader for a recording - deep-imported by apps.
  'src/state/measurements-slice.ts',
  'src/state/measurements-view.ts',
  'src/state/recording-measurements.ts',
  'src/state/tracking-slice.ts',
  'src/state/tracking-quality.ts',
  'src/state/gps-event-coordinator.ts',
  'src/state/gps-ar-pose-sampler.ts',
  // Deep-imported by the recorder's qr-debug-controller (selectDerivedQrPlacement)
  // — same barrel-avoidance rationale as the ar/qr-* entries above.
  'src/state/qr-detected-slice.ts',
  'src/state/segmenting-actions.ts',
  'src/state/recording-replayer.ts',
  'src/state/replay-engine.ts',
  // Desktop-replay composer + its occupancy subscriber - deep-imported by
  // consumer apps (PhysicsDemo) via the `./state/*` wildcard, so each must be
  // a per-file dist entry (a missing entry breaks Vite resolution at runtime).
  'src/state/replay-session.ts',
  'src/state/replay-occupancy-subscriber.ts',
  'src/state/store-subscribers.ts',
  // state/replay-session and state/store-subscribers are re-export shims: the
  // real modules live in composition/ (they import visualization/), and both
  // paths are published so existing deep imports keep working.
  'src/composition/replay-session.ts',
  'src/composition/store-subscribers.ts',
  'src/state/subscribe-to-selector.ts',
  // The session GPS extent the Recorder's QR mint reads.
  'src/state/gps-extent-tracker.ts',
  // Re-export the alignment maturity and position precision modules from
  // utils/ (below), so their published `./state/*` paths keep working.
  'src/state/alignment-maturity.ts',
  'src/state/position-precision.ts',

  // storage/
  'src/storage/index.ts',
  // The packed depth sample (scan pass S2): deep-imported by the Tour
  // Viewer's opt-in field test, which reports a recording's bytes as written
  // since S2; the `./storage/*` wildcard advertises the subpath.
  'src/storage/depth-sample-codec.ts',
  'src/storage/file-system-utils.ts',
  'src/storage/null-storage-backend.ts',
  'src/storage/opfs-storage.ts',
  'src/storage/opfs-storage-backend.ts',
  'src/storage/storage-backend.ts',
  'src/storage/zip-export.ts',
  'src/storage/zip-append.ts',
  'src/storage/zip-reader.ts',
  'src/storage/zip-coverage-embed.ts',
  // Archive caps and their validation: the splat trainer's reader deep-imports
  // `resolveArchiveLimits` via the `./storage/*` wildcard.
  'src/storage/archive-limits.ts',
  // The capped read of a response body, for apps that read a public data
  // service (the RecorderApp's survey points).
  'src/storage/capped-response-body.ts',
  // The store-mode writer trio behind the Tour Viewer's zip rebuild:
  // deep-imported via the `./storage/*` wildcard, so each must be built
  // per-file.
  'src/storage/zip-entry-path.ts',
  'src/storage/pack-files-as-zip.ts',
  'src/storage/zip-rebuild.ts',
  // Range-based zip streaming transport — the `./storage/*` exports wildcard
  // advertises every one of these subpaths, so each must be built per-file
  // (same reasoning as the utils/qr-payload entries below; a missing entry
  // breaks Vite resolution at runtime for deep imports).
  'src/storage/byte-source.ts',
  'src/storage/range-probe.ts',
  'src/storage/remote-range-byte-source.ts',
  'src/storage/local-cache-byte-source.ts',
  'src/storage/bounded-local-cache-store.ts',
  'src/storage/open-remote-archive.ts',
  'src/storage/share-link.ts',
  'src/storage/structural-read-error.ts',
  'src/storage/zip-byte-source-reader.ts',
  // File System Access write-with-abort helper — deep-imported by three
  // recorder storage modules (ref-point-loader, scenario-zip-export,
  // coverage-backfill). The `./storage/*` exports wildcard advertises this
  // subpath, so it must be built per-file.
  'src/storage/write-file-or-abort.ts',
  // The `session.json` builder the Recorder and the Tour Viewer's
  // troubleshooting recording share (deep-imported, 2026-09-28).
  'src/storage/session-metadata-record.ts',
  // The save modules moved here from the Tour Viewer's desktop editor so
  // other apps can share them: saving in place, the picker's rejection,
  // when to save by itself, the one save slot and the picker check - deep
  // imports only, kept out of the `storage` barrel the root re-exports.
  'src/storage/save-target.ts',
  'src/storage/picker-errors.ts',
  'src/storage/autosave.ts',
  'src/storage/save-slot-wait.ts',
  // Shared by the Tour Viewer and the Recorder for their recording folders
  // (the per-folder Web Lock, the rebuilt session.json of a killed
  // recording and the repair of its folder, the IndexedDB store of
  // picked-file handles): deep imports through the ./storage/* wildcard,
  // so per-file entries.
  'src/storage/folder-locks.ts',
  // The hand-over of a scan between the recorder and the splat page, and the
  // file handles that both keep - deep-imported by apps.
  'src/storage/scan-handover.ts',
  'src/storage/kept-file-handles.ts',
  'src/storage/scan-file-handles.ts',
  'src/storage/unfinished-scans.ts',
  'src/storage/orphan-session-metadata.ts',
  'src/storage/repair-session-folder.ts',
  'src/storage/key-value-db.ts',
  'src/storage/file-picker.ts',

  // test-utils/ (advertised in `exports`; consumed by RecorderApp tests)
  'src/test-utils/browser-mocks.ts',
  'src/test-utils/stepped-storage.ts',
  'src/test-utils/zip-round-trip-helpers.ts',
  'src/test-utils/pointer-gestures.ts',
  // Synthetic depth samples at exact world points — consumed by the OsmDemo's
  // auto-elevation tests (M4 wiring), which exercise the REAL fold →
  // floor-estimate → offset chain against a demo-owned grid. Advertised by the
  // `./test-utils/*` wildcard, so it must be built per-file like the rest.
  'src/test-utils/synthetic-depth-samples.ts',
  // Upright look-at camera poses, used by the Tour Viewer's synthetic
  // recording builder for its walk.
  'src/test-utils/synthetic-qr-walk.ts',
  // The STORE-mode central-directory reader - it reads an archive back
  // with a parser independent of the library that wrote it, so a shared
  // misreading of the zip format cannot cancel itself out. Consumed by
  // the Tour Viewer's finish tests, which assert the PATHS a published
  // archive actually carries. Advertised by the wildcard export and
  // documented, but never built, so no sibling could import it.
  'src/test-utils/zip-central-directory.ts',
  // The integrated SLAM drift and GPS noise models the Recorder's
  // left-behind sweep measured D28 with, shared with the Tour Viewer's
  // authoring-settle sweep so both measure the same drift.
  'src/test-utils/integrated-slam-drift.ts',
  // Generators of valid tours (texts at every cap, blocks of every kind
  // and view, version 3 manifests), shared with the Tour Viewer's property
  // tests so both packages test against the same notion of a valid file.
  'src/test-utils/tour-arbitraries.ts',
  'src/test-utils/tour-signing-fixture.ts',
  // Uniform number draws (and their seams) for property tests, shared with
  // the RecorderApp, the Tour Viewer and the OSM demo so every package draws
  // places and bearings the same, validated way.
  'src/test-utils/uniform-arbitrary.ts',
  // Rays with known errors, for the tests of apps that measure with rays.
  'src/test-utils/aim-rays.ts',
  // The same as the recorded actions of the measurements slice.
  'src/test-utils/measuring-rays.ts',
  // Synthetic revisit corrections, shared with the RecorderApp's tests of
  // the objects a drift correction re-places (reference points, the stats
  // row) so both packages build corrections the same way.
  'src/test-utils/revisit-correction-fixtures.ts',
  // The page and wake lock `utils/run-guard` works on, shared with the Tour
  // Viewer's tests of a training.
  'src/test-utils/fake-guard-env.ts',

  // types/
  'src/types/index.ts',
  'src/types/ar-types.ts',
  'src/types/geo-types.ts',

  // utils/
  'src/utils/index.ts',
  // The maturity floor and the first-mature-alignment pick, deep-imported
  // by the Tour Viewer's authoring settle.
  'src/utils/alignment-maturity.ts',
  // One judgement of position precision for every app ("code", GPS with a
  // number, or none) and whether it can tell two targets apart. Apps reach
  // it through `./utils/*`, or through `./state/*`, whose
  // `state/position-precision.ts` re-exports it.
  'src/utils/position-precision.ts',
  // The build-stamp reader, deep-imported by the RecorderApp and the Tour
  // Viewer (moved from the RecorderApp 2026-09-28).
  'src/utils/build-info.ts',
  'src/utils/concurrency.ts',
  // The one CRC-32 (ZIP entries, PNG chunks); the recorder's burst lab
  // deep-imports it through the ./utils/* exports wildcard.
  'src/utils/crc32.ts',
  // The teardown helper that runs every dispose step, deep-imported by the
  // RecorderApp's replay layers.
  'src/utils/run-all-then-throw.ts',
  // The clean-up loop that warns and goes on, deep-imported by OsmDemo's
  // globe and the Tour Viewer's globe editor.
  'src/utils/undo-all.ts',
  // The apps' ?debug=1 reader, deep-imported by the RecorderApp and the
  // TourViewer.
  'src/utils/debug-flag.ts',
  // Local-time date stamping for downloaded/shared file names, deep-imported
  // by TourViewer and OsmDemo.
  'src/utils/dated-file-name.ts',
  // Per-frame GPU draw-cost formatter, shared by perf-recorder and OsmDemo.
  'src/utils/draw-cost.ts',
  // Deep-imported by the Tour Viewer's recording folder; built per-file for
  // the ./utils/* exports wildcard.
  'src/utils/drop-empty-file.ts',
  // Keeps the screen on during a long run and notices a hidden page; deep-
  // imported by apps.
  'src/utils/run-guard.ts',
  // The free storage of a quota estimate, for both apps' low-storage
  // warnings; deep-imported through ./utils/*.
  'src/utils/free-storage.ts',
  'src/utils/failure-tracker.ts',
  // The finite-positive rule and the worse of two accuracies,
  // deep-imported by the Tour Viewer.
  'src/utils/finite-positive.ts',
  // Points, lengths and areas measured with rays, and the vector maths they
  // share with the app that shows them; built per-file for ./utils/*.
  'src/utils/measured-point.ts',
  'src/utils/measured-shape.ts',
  'src/utils/vector3.ts',
  // The usable-position rule; built per-file for the ./utils/* exports
  // wildcard.
  'src/utils/finite-triple.ts',
  'src/utils/escape-html.ts',
  'src/utils/format-file-size.ts',
  'src/utils/fused-path.ts',
  // The shared quaternion angle kernel, deep-imported by the recorder's
  // anchors check page.
  'src/utils/geodesic-angle.ts',
  'src/utils/list-formatter.ts',
  'src/utils/logger.ts',
  // The apps' Sentry configuration (moved from the RecorderApp) - deep-imported
  // by the Recorder, the OSM demo and the Tour Viewer (NOT via the `/utils`
  // barrel: it starts a third-party SDK). Built per-file for the `./utils/*`
  // wildcard.
  'src/utils/app-monitor.ts',
  'src/utils/report-setting.ts',
  'src/utils/report-switch.ts',
  'src/utils/sentry-options.ts',
  // Deep-imported by the workers of the apps, which must not load the SDK.
  'src/utils/worker-errors.ts',
  // The OSM basemap's URL, attribution and zoom ceiling — deep-imported by the
  // recorder's map views and by the OSM demo (NOT via the `/utils` barrel,
  // which feeds `src/index.ts`'s `export *` and would put three basemap
  // constants on the package's root export surface). The `./utils/*` exports
  // wildcard advertises this subpath, so it must be built per-file.
  'src/utils/osm-tiles.ts',
  // Persisted-options validation primitive — deep-imported by the recorder's
  // recording-options catalog (NOT via the `/utils` barrel, which would pull in
  // the logger and friends). The `./utils/*` exports wildcard advertises this
  // subpath, so it must be built per-file.
  'src/utils/validate-option-fields.ts',
  // Touch-gesture guard for range inputs — deep-imported by the recorder's
  // settings modal and by the demo apps' control panels (NOT via the `/utils`
  // barrel, which would pull in the logger and friends). The `./utils/*`
  // exports wildcard advertises this subpath, so it must be built per-file.
  'src/utils/slider-scroll-guard.ts',
  // Compass-influence mapping - deep-imported by the OSM demo and the recorder's
  // in-recording settings wheel (NOT via the `/utils` barrel). The `./utils/*`
  // exports wildcard advertises this subpath, so it must be built per-file.
  'src/utils/compass-influence-mapping.ts',
  'src/utils/format-distance.ts',
  // The one `.glb` chunk reader, behind the tour's inertness check and
  // deep-imported by the Tour Viewer's model optimizer and its check page
  // (NOT via the `/utils` barrel). Built per-file for the `./utils/*`
  // wildcard.
  'src/utils/glb-chunks.ts',
  // Bearing normalizer — deep-imported by the OSM demo (NOT via the `/utils`
  // barrel, which would pull in the logger and friends). The `./utils/*`
  // exports wildcard advertises this subpath, so it must be built per-file.
  // Shared rather than copied because the early return is a CONTRACT: without
  // it `360 − ε` snaps to 0, a full turn that never happened.
  'src/utils/bearing-degrees.ts',
  // NUE direction → geographic bearing, deep-imported by the OSM demo's AR
  // HUD and used by the AR sun check (lifted from OsmDemo 2026-09-24).
  // Built per-file for the `./utils/*` wildcard, like the above.
  'src/utils/nue-bearing.ts',
  // CSS cubic-bezier timing functions — deep-imported by the wayfinding
  // HUD's diamond entrance (NOT via the `/utils` barrel, which would pull in
  // the logger and friends). The `./utils/*` exports wildcard advertises
  // this subpath, so it must be built per-file.
  'src/utils/cubic-bezier-easing.ts',
  // Median family — deep-imported by the recorder (yaw-churn.ts) since
  // 2026-09-04. Built per-file for the same reason as bearing-degrees: the
  // './utils/*' wildcard advertises the subpath, and without an entry here
  // tsc and vitest resolve it while Vite in the browser does not (found by
  // the recorder e2e stage, 26 minutes into a cascade).
  'src/utils/median.ts',
  // The planning helpers of the walk's pieces, deep-imported by the Tour
  // Viewer's splat trainer.
  'src/utils/spacing.ts',
  // PINHOLE intrinsics from a projection matrix - deep-imported by the
  // Recorder's COLMAP export and the Tour Viewer's splat trainer reader.
  'src/utils/pinhole-from-projection.ts',
  // The nearest-rank percentile - deep-imported by QrTrackingDemo's
  // ?qrperf tallies and by the frame-time helpers below; per-file for the
  // './utils/*' wildcard, like median.ts.
  'src/utils/percentile.ts',
  // The frame-time ring (moved from OsmDemo 2026-10-03) -
  // deep-imported by OsmDemo's AR sun shadow session and served to the
  // globe lab's recorder; per-file for the './utils/*' wildcard.
  'src/utils/frame-times.ts',
  // The frame recorder's run, its phone-readable report and the frame
  // target, loaded by the globe lab's perf panel; per-file for the
  // './utils/*' wildcard so the typed Globe package can import them.
  'src/utils/frame-run.ts',
  'src/utils/frame-run-report.ts',
  'src/utils/frame-target.ts',
  // The GLSL float-literal formatter, for shader code that interpolates
  // TypeScript constants (the globe lab's air and cloud passes).
  'src/utils/glsl-float.ts',
  // The shader patch helpers, deep-imported by the OSM demo's cell
  // materials; per-file for the './utils/*' wildcard.
  'src/utils/chain-shader-patch.ts',
  // The one seeded generator, deep-imported by the globe lab and the Tour
  // Viewer instead of their private copies.
  'src/utils/mulberry32.ts',
  // The locate buttons' shared behaviour (labels, error mapping, the fix
  // each failure names, one request) - deep-imported by the OSM demo's
  // locate control and served to the globe lab's pin. Built per-file for
  // the `./utils/*` wildcard, like the above.
  'src/utils/locate-state.ts',
  'src/utils/toast-core.ts',
  // An image's size from its header: the Tour Viewer measures a figure before
  // it decodes it.
  'src/utils/image-header.ts',
  'src/utils/cut-background.ts',
  // Capped, strict base64 data: URIs: the tour media check and the Tour
  // Viewer's glTF repack decode with it.
  'src/utils/data-uri.ts',
  // Both GPS actions' payloads (core 1.26's recordGpsEventBatch beside
  // recordGpsEvent) - deep-imported by the Tour Viewer's recording folders
  // and the recorder's timing page, so per-file for the `./utils/*` wildcard.
  'src/utils/gps-event-actions.ts',
  // QR launch payload codec — deep-imported by the TourViewer app: the decode
  // side (codec-dictionary) implements the ?qr= launch-handler dispatch, and
  // the encode side (qr-launch-url) is the authoring counterpart that builds
  // the printable launch URLs. The `./utils/*` exports wildcard advertises
  // these subpaths, so they must be built per-file.
  'src/utils/qr-payload/codec-dictionary.ts',
  'src/utils/qr-payload/qr-launch-url.ts',
  // The rest of the printed-code contract, shared by every app that prints
  // or scans one: the decode half of the launch contract, the print planning,
  // the code's identity, and the is-this-ours safety gate that must run before
  // any of them.
  'src/utils/qr-payload/qr-launch-dispatch.ts',
  'src/utils/qr-payload/qr-print-plan.ts',
  // The printable multi-code PDF: deep-imported by the Tour Viewer's print
  // panel, and shaped so the recorder can print the same sheet without a
  // second implementation.
  'src/utils/qr-payload/qr-print-pdf.ts',
  // The one Drive file-id parser, deep-imported by the Tour Viewer.
  'src/utils/drive-file-id.ts',
  // The one Drive proxy choice per page host, deep-imported by the Tour
  // Viewer and the Recorder's QR level source.
  'src/utils/drive-proxy-url.ts',
  // The one copy-to-clipboard-with-feedback sequence, deep-imported by the
  // Tour Viewer.
  'src/utils/copy-with-feedback.ts',
  // The device probe, deep-imported by OsmDemo's perf log and the
  // Recorder's diagnostics notes.
  'src/utils/perf-device.ts',
  // Bounded frame-time perf recorder and report builder, deep-imported by
  // OsmDemo and future consumers.
  'src/utils/perf-recorder.ts',
  // Window frame statistics for the Recorder's perf samples.
  'src/utils/frame-histogram.ts',
  // Its text encoding: the Tour Viewer previews the poster text as the PDF
  // prints it.
  'src/utils/qr-payload/pdf-text.ts',
  'src/utils/qr-payload/qr-code-id.ts',
  'src/utils/qr-payload/qr-code-origin.ts',
  // QR anchor minting + level schema + tracking controller: deep-importable
  // via the `./ar/*` wildcard for the TourViewer's authoring mode (the /ar/qr
  // barrel would eagerly pull the whole QR cluster into node unit tests), so
  // each must be built per-file.
  'src/ar/qr/qr-geo-pose-minting.ts',
  // The level/manifest-shared geo-pose validator.
  'src/ar/qr/geo-pose.ts',
  // The JSON type guards those parsers share (one copy per
  // package) - under the `./utils/*` wildcard, so per-file.
  'src/utils/json-guards.ts',
  // A time limit a blocked thread does not use up.
  'src/utils/within.ts',
  // Hex/SHA-256, base58btc and did:key for archive integrity and signing.
  'src/utils/sha256-hex.ts',
  // Tasks in order per key (moved from the Tour Viewer with the save group).
  'src/utils/keyed-chain.ts',
  'src/utils/base58btc.ts',
  'src/utils/did-key.ts',
  'src/utils/qr-payload/base64url.ts',
  // The pairing code of the Tour Viewer's two-phone check.
  'src/utils/qr-payload/base32up.ts',
  'src/ar/qr/qr-level.ts',
  'src/ar/qr/qr-level-archive.ts',
  'src/ar/qr/qr-mint-level.ts',
  'src/ar/qr/qr-sighting-accumulator.ts',
  'src/ar/qr/qr-anchor-mint.ts',
  // Which alignment the Recorder mints a code through.
  'src/ar/qr/qr-mint-alignment-tracker.ts',
  'src/ar/qr/qr-gps-vote.ts',
  // Shared per-code vote budget: both the TourViewer and the RecorderApp
  // gate their dispatchVotes on it, so it must be deep-importable.
  'src/ar/qr/qr-vote-budget.ts',
  'src/ar/qr/qr-tracking-controller.ts',
  // The fused QR pose per code: the TourViewer votes and mints with it,
  // deep-imported like the controller.
  'src/ar/qr/qr-fused-pose-source.ts',
  'src/ar/qr/qr-fused-pose.ts',

  // visualization/
  'src/visualization/index.ts',
  'src/visualization/accuracy-circles.ts',
  // Ambient occlusion for the 3D apps, deep-imported by OsmDemo via the
  // `./visualization/*` wildcard (never the barrel).
  'src/visualization/ambient-occlusion.ts',
  // The physical sky, deep-imported by OsmDemo via `./visualization/*` (the
  // wildcard spans the `atmosphere/` folder). The auto-exposure's parameters:
  // OsmDemo's light dialog starts from them.
  'src/visualization/atmosphere/atmosphere-exposure.ts',
  'src/visualization/atmosphere/atmosphere-fallback.ts',
  'src/visualization/atmosphere/atmosphere-haze.ts',
  // The fog around a drawn city, deep-imported by OsmDemo; the size of its edge
  // map too, by the module that makes one.
  'src/visualization/atmosphere/ground-fog.ts',
  'src/visualization/atmosphere/ground-fog-looks.ts',
  'src/visualization/atmosphere/ground-fog-maps.ts',
  'src/visualization/atmosphere/sky-atmosphere.ts',
  // The sky's low-level building blocks (its model, CPU scattering twin,
  // GLSL and LUT passes) and the clouds, loaded by the globe lab by page
  // path; built per-file so the typed Globe package reaches them through
  // the published `./visualization/*` wildcard (low-level deep imports:
  // the README says they are not covered by semver and may change in a
  // minor release).
  'src/visualization/atmosphere/atmosphere-glsl.ts',
  'src/visualization/atmosphere/atmosphere-luts.ts',
  'src/visualization/atmosphere/atmosphere-model.ts',
  'src/visualization/atmosphere/atmosphere-scattering.ts',
  'src/visualization/atmosphere/cloud-coverage.ts',
  'src/visualization/atmosphere/cloud-hex.ts',
  'src/visualization/atmosphere/cloud-layer.ts',
  'src/visualization/atmosphere/cloud-live-noise.ts',
  'src/visualization/atmosphere/cloud-shadow.ts',
  'src/visualization/atmosphere/cloud-sheet.ts',
  'src/visualization/atmosphere/cloud-slab.ts',
  'src/visualization/atmosphere/cloud-soft-light.ts',
  // The range check of a veil's rise, which OsmDemo makes before it changes
  // its light.
  'src/visualization/atmosphere/horizon-veil.ts',
  // The map look's weighted parameters and the altitude blend the globe's
  // sky hand-over shares with ground apps.
  'src/visualization/atmosphere/map-look.ts',
  // The open water near the camera and the fountains' jets, deep-imported by
  // the map demo.
  'src/visualization/atmosphere/open-water-surface.ts',
  'src/visualization/fountain-spray.ts',
  'src/visualization/alignment-lerper.ts',
  // AR shadows on the room mesh, deep-imported by the PhysicsDemo via
  // `./visualization/*`.
  'src/visualization/ar-shadows.ts',
  'src/visualization/ar-world-group-alignment.ts',
  'src/visualization/camera-follower.ts',
  'src/visualization/css3d-renderer-manager.ts',
  'src/visualization/diamond-entrance.ts',
  'src/visualization/diamond-marker-texture.ts',
  'src/visualization/frame-conversions.ts',
  // Blob → upright THREE.Texture (promoted from the recorder) —
  // deep-imported by the recorder and the TourViewer via the
  // `./visualization/*` wildcard, so it must be built per-file.
  'src/visualization/frame-texture-decoder.ts',
  'src/visualization/frustum-visibility.ts',
  'src/visualization/gps-anchor.ts',
  'src/visualization/gps-compass-cubes.ts',
  'src/visualization/gps-event-markers.ts',
  // The painted-ground patch, deep-imported by OsmDemo's WebGL harness via
  // the `./visualization/*` wildcard.
  'src/visualization/ground-paint.ts',
  // The ground colour a city and the globe around it share: the map demo and
  // the Globe package compile the same text.
  'src/visualization/ground-base-colour.ts',
  'src/visualization/occlusion-mesh.ts',
  // Instanced debug-cube visualizer of the occupancy grid - promoted from the
  // recorder so every consumer gets both mesh styles. Deep-imported by the
  // recorder (main.ts / replay-mode.ts) and the PhysicsDemo via the
  // `./visualization/*` wildcard, so it must be a per-file dist entry (a
  // missing entry breaks Vite resolution at runtime).
  'src/visualization/occupancy-cubes-visualizer.ts',
  // Main-thread driver for the occluder Web Worker offload — deep-imported by
  // the recorder's worker client, so it must be a dist entry.
  'src/visualization/occluder-mesh-driver.ts',
  'src/visualization/occluder-mesh-worker-client.ts',
  'src/visualization/occluder-sink.ts',
  'src/visualization/hit-test-reticle.ts',
  'src/visualization/leaflet-map-overlay.ts',
  'src/visualization/lerp-utils.ts',
  'src/visualization/map-data.ts',
  'src/visualization/map-overlay-draw.ts',
  // The summary map's shell and the OSM basemap layer (moved from the
  // RecorderApp 2026-10-01) - deep-imported by the Recorder and,
  // dynamically, by the Tour Viewer's summary via `./visualization/*`.
  'src/visualization/osm-tile-layer.ts',
  'src/visualization/summary-map-shell.ts',
  // Engine-free desktop pointer raycast helper - deep-imported by consumer
  // apps (PhysicsDemo) via `./visualization/*`.
  'src/visualization/pointer-picking.ts',
  // Shared Stats.js perf overlay (2026-07-17 promotion of the recorder +
  // PhysicsDemo copies) — deep-imported by both via `./visualization/*`, so it
  // must be a per-file dist entry (a missing entry breaks Vite resolution at
  // runtime).
  'src/visualization/perf-stats-overlay.ts',
  // The AR sun shadow prototype: the shadow-casting sun light and its pure
  // rig.
  'src/visualization/sun-shadow.ts',
  'src/visualization/sun-shadow-rig.ts',
  // The cached two-map city shadow: controller, shader rewrite, fit, rules
  // and the shadow-flag writer, each deep-imported via `./visualization/*`.
  'src/visualization/two-map-sun-shadow.ts',
  'src/visualization/two-map-shadow.ts',
  'src/visualization/shadow-fit.ts',
  'src/visualization/two-map-shadow-rig.ts',
  'src/visualization/shadow-casting.ts',
  // The flat shadow receiver, the ground under a cast sun shadow.
  'src/visualization/shadow-receiver.ts',
  // A flat picture of a person that stands in the scene and faces the viewer.
  'src/visualization/standing-figure.ts',
  // The compile-and-link check behind a switch that recompiles programs.
  'src/visualization/program-compile-check.ts',
  // Shared canvas-text sprite helper (2026-07-17 wayfinding graduation).
  'src/visualization/text-sprite.ts',
  'src/visualization/three-dispose.ts',
  'src/visualization/vis-colors.ts',
  // Wayfinding HUD presenter + pure placement seam (2026-07-17 graduation) —
  // deep-imported by consumer apps (WayfindingHudDemo) via `./visualization/*`,
  // so each must be a per-file dist entry (a missing entry breaks Vite
  // resolution at runtime).
  'src/visualization/wayfinding-hud.ts',
  'src/visualization/wayfinding-placement.ts',
  // Deep-imported by the recorder's grid wiring.
  'src/visualization/viewer-pose.ts',
  // Advertised as a deep import by the CHANGELOG and the `./visualization/*`
  // wildcard; the repo-config guard reads the CHANGELOG's "(deep import)"
  // markers, so an advertised module without an entry fails at the gate.
  'src/visualization/wayfinding-targets.ts',
];

export default defineConfig({
  entry: entryFiles.map((p) => resolve(projectRoot, p)),
  tsconfig: resolve(projectRoot, 'tsconfig.app.json'),
  format: ['esm'],
  dts: true,
  outDir: resolve(projectRoot, 'dist'),
  clean: true,
  outExtensions: () => ({ js: '.js', dts: '.d.ts' }),
  deps: {
    neverBundle: [
      'three',
      'leaflet',
      'h3-js',
      '@zip.js/zip.js',
      'vitest',
      // The shipped test generators (test-utils/tour-arbitraries) use the
      // consumer's fast-check, never a private copy.
      'fast-check',
    ],
    // Apps consume this package through dist, where an inlined package is no
    // longer under node_modules: its licence would be missing on every page and
    // nothing would say so (scripts/third-party-licences.mjs.md). So a package
    // whose code would be inlined fails the build. Declare it as a dependency or
    // a peer; do not list it here.
    onlyBundle: [],
  },
});
