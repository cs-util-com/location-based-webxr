# settings-modal.ts

## Purpose

The settings page of the start screen. It configures recording options (depth sampling, image capture, occupancy, visualization, compass debug, QR, …) with sliders, checkboxes and selects.

## Architecture: declarative option↔DOM binding

The per-control wiring is a table, `OPTION_BINDINGS`, with one entry per form control. Each entry is a call of the function for its kind, and that function holds everything specific to the kind (element type, how to `show` an option in the control, how to `store` the control's value in the options):

- `checkbox(id, path, enabledWhen?)`
- `slider(id, path, { range, format, enabledWhen?, toSlider?, fromSlider? })`: `range` comes from the validation `*_CONSTRAINTS`, in slider units; `format` writes the `${id}-value` label; `toSlider`/`fromSlider` convert units (used by the cm↔m voxel size).
- `select(id, path, enabledWhen?, normalize?)`: `normalize` maps a missing or unknown value to a known one, on show and on store (used by the blur metric).

`path` names the option field once, as a dotted path such as `'images.motionFilter.enabled'`. Its type `FieldPath<V>` lists only the fields of the type the control edits, so a misspelt field, or a number field on a checkbox, does not compile. `fieldAccess` turns the path into the typed read and write. It assumes every option group exists, which `loadRecordingOptions` and `resetRecordingOptions` guarantee.

A small engine consumes the table:

- `bindOptionControls()` (from `initSettingsModal`) resolves each entry against the DOM (`instanceof`-checked; a missing/wrong-typed element logs a warning and stays inert), applies slider min/max/step once, and attaches the listener (`input` for sliders, `change` for checkboxes/selects). The listener stores the value only while a working copy exists, and always refreshes the gating.
- `populateForm(options)` shows the options in every bound control (values and labels).
- `refreshControlStates()` re-evaluates every `enabledWhen` after any control event and after populate. Gating reads the **DOM state** of the controlling checkboxes (not the working copy) so it stays evaluable while the modal is hidden — pinned by the compass-gating tests.

**Adding an option = one table entry + its item in `settings-groups.ts`.** Never hand-write a handler/populate pair. A typo'd id fails the binding-completeness test (see Tests) instead of shipping a dead control.

## Public API

### Functions

| Function                                           | Input               | Output                     | Description                                       |
| -------------------------------------------------- | ------------------- | -------------------------- | ------------------------------------------------- |
| `initSettingsModal(callback?, clearCb?, closeCb?)` | `(options) => void` | `void`                     | Initializes modal, binds the table, wires buttons |
| `showSettingsModal()`                              | -                   | `void`                     | Shows modal, loads current options                |
| `hideSettingsModal()`                              | -                   | `void`                     | Hides modal, discards unsaved changes             |
| `isSettingsModalVisible()`                         | -                   | `boolean`                  | Check if modal is currently shown                 |
| `getWorkingOptions()`                              | -                   | `RecordingOptions \| null` | Get current unsaved options (for testing)         |
| `getOptionBindingIdsForTesting()`                  | -                   | `{id, kind}[]`             | Table ids/kinds for the binding-completeness test |

> **Note:** `index.html` holds the empty page; `settings-groups.ts` builds the groups. Tests use `../test-utils/html-fixtures.ts` to load production HTML, ensuring tests always match the actual UI.

### UI Elements Expected

| Element ID                                | Type     | Purpose                                                                                                                                                                                          |
| ----------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `settings-modal`                          | div      | Modal container (should have `hidden` class)                                                                                                                                                     |
| `btn-settings-close`                      | button   | Closes modal without saving                                                                                                                                                                      |
| `btn-settings-save`                       | button   | Saves and closes modal                                                                                                                                                                           |
| `btn-settings-reset`                      | button   | Resets to defaults                                                                                                                                                                               |
| `depth-enabled`                           | checkbox | Toggle depth sampling                                                                                                                                                                            |
| `depth-interval`                          | range    | Depth sample interval slider                                                                                                                                                                     |
| `depth-interval-value`                    | span     | Display for interval value                                                                                                                                                                       |
| `depth-grid`                              | range    | Grid size slider                                                                                                                                                                                 |
| `depth-grid-value`                        | span     | Display for grid value                                                                                                                                                                           |
| `depth-rgb`                               | checkbox | Toggle RGB voxel coloring (default on)                                                                                                                                                           |
| `images-enabled`                          | checkbox | Toggle image capture                                                                                                                                                                             |
| `images-interval`                         | range    | Image capture interval slider (250 ms-10 s)                                                                                                                                                      |
| `images-interval-value`                   | span     | Display for interval value — "2.0s"/"1.25s" at ≥1 s (two decimals for quarter-second values; `toFixed(1)` would round 1250 → "1.3s"), exact "250 ms" below                                       |
| `images-quality`                          | range    | JPEG quality slider                                                                                                                                                                              |
| `images-quality-value`                    | span     | Display for quality value                                                                                                                                                                        |
| `images-resolution-divisor`               | range    | Resolution divisor slider (1=full … 8)                                                                                                                                                           |
| `images-resolution-divisor-value`         | span     | Display: "1× (full)", "÷2 (half)", etc                                                                                                                                                           |
| `btn-images-splat-preset`                 | button   | "Capture for Gaussian splatting": sets `images.intervalMs` 250, `resolutionDivisor` 3, `quality` 0.7 (`SPLAT_CAPTURE_IMAGE_PRESET`), and raises a too low move speed limit                       |
| `btn-images-default-preset`               | button   | "Default image capture": sets the first three fields back to `DEFAULT_RECORDING_OPTIONS.images` (1000 ms, 2, 0.7)                                                                                |
| `images-splat-preset-hint`                | p        | One-line cost hint: images at about four times the rate of the default at a smaller size; the recording and the frame tiles grow with the rate; the raised limit                                 |
| `images-motion-filter`                    | checkbox | Toggle the blurry-frame motion gate (default on; disabled when capture off)                                                                                                                      |
| `images-quality-filter`                   | checkbox | Toggle the blur/blackness image-content gate (default **on**; disabled when capture off)                                                                                                         |
| `images-blur-metric`                      | select   | Quality gate: sharpness metric (`variance-of-laplacian` default / `high-frequency-energy-ratio` experimental); membership-validated against `BLUR_METRIC_IDS`; disabled when capture or gate off |
| `images-blur-threshold`                   | range    | Quality gate: relative blur sensitivity `k` (`QUALITY_FILTER_CONSTRAINTS.blurRelativeThreshold`); drop a frame when sharpness < k·recent-median; disabled when capture or gate off               |
| `images-blur-threshold-value`             | span     | Display: "0.50 (drop < 50% of median)"                                                                                                                                                           |
| `images-min-luminance`                    | range    | Quality gate: absolute black cutoff (0–255 luma, `QUALITY_FILTER_CONSTRAINTS.minMeanLuminance`; 0 = off); disabled when capture or gate off                                                      |
| `images-min-luminance-value`              | span     | Display: "10 / 255" or "0 (off)"                                                                                                                                                                 |
| `images-max-angular`                      | range    | Motion gate: max rotation speed (rad/s, `MOTION_FILTER_CONSTRAINTS`); disabled when capture or gate off                                                                                          |
| `images-max-angular-value`                | span     | Display: "0.60 rad/s (≈34°/s)"                                                                                                                                                                   |
| `images-max-linear`                       | range    | Motion gate: max move speed (m/s); disabled when capture or gate off                                                                                                                             |
| `images-max-linear-value`                 | span     | Display: "0.50 m/s"                                                                                                                                                                              |
| `occupancy-cell-size`                     | range    | Voxel size slider — **cm** (1–20)                                                                                                                                                                |
| `occupancy-cell-size-value`               | span     | Display: "16 cm" (default)                                                                                                                                                                       |
| `occupancy-min-confidence`                | range    | Voxel noise filter — min observations to render (1–10)                                                                                                                                           |
| `occupancy-min-confidence-value`          | span     | Display: count, or "1 (unfiltered)"                                                                                                                                                              |
| `occupancy-live-occlusion`                | checkbox | Live occluder from the depth of the current camera frame (experimental, default **off**)                                                                                                         |
| `occupancy-persistent-occlusion`          | checkbox | Occluder mesh built from the remembered voxels (default on)                                                                                                                                      |
| `occupancy-occluder-mesh-mode`            | select   | Mesher of the persistent occluder: `smooth` (default), `greedy`, `corner-fit`                                                                                                                    |
| `occupancy-occluder-debug-style`          | select   | Makes the occluder mesh visible for debugging: `off` (default), `matcap`, `depth-shaded`, `wireframe`, `depth-shaded-wireframe`                                                                  |
| `occupancy-occluder-radius`               | range    | Radius of the occluder mesh around the camera in m (0 = unlimited, default 25)                                                                                                                   |
| `occupancy-occluder-radius-value`         | span     | Display: "25 m" or "unlimited"                                                                                                                                                                   |
| `frame-tile-display-divisor`              | range    | Display resolution of the frame tiles, as a divisor of the captured size (default 2)                                                                                                             |
| `frame-tile-display-divisor-value`        | span     | Display: "1× (full)", "÷2 (half)", etc                                                                                                                                                           |
| `frame-tile-max-tiles`                    | range    | Most frame tiles drawn, live and in a replay (0 = unlimited, default 100)                                                                                                                        |
| `frame-tile-max-tiles-value`              | span     | Display: "100" or "unlimited"                                                                                                                                                                    |
| `viz-frame-tiles`                         | checkbox | Live overlay: captured camera frames (default on)                                                                                                                                                |
| `viz-occupancy-cubes`                     | checkbox | Live overlay: occupancy depth cubes (default on)                                                                                                                                                 |
| `viz-gps-alignment-markers`               | checkbox | Live overlay: GPS+VIO alignment spheres (default on)                                                                                                                                             |
| `viz-compass-cubes`                       | checkbox | Live overlay: compass orientation cubes (default on)                                                                                                                                             |
| `viz-heading-up-map`                      | checkbox | Rotate the live minimap to the user's heading (heading-up) instead of north-up (default on; live-only)                                                                                           |
| `viz-stats-overlay`                       | checkbox | Stats.js performance panels (FPS / frame ms / MB; default **off**; also applies to replay — see the group note below)                                                                            |
| `compass-cold-start-override`             | checkbox | Compass Stage 0 — cold-start yaw override (default **on**)                                                                                                                                       |
| `compass-rotation-prior`                  | checkbox | Compass Stage C — trust-machine-gated rotation prior (default **off**; **greyed out while the experiment is on** — implied at 15° tolerance, stored value kept and still recorded)               |
| `compass-webxr-consistency`               | checkbox | "Consistency gate" - compass↔WebXR drift health factor (default **off**; label deliberately avoids the word "trust", which is reserved for the compass↔GPS trust machine)                        |
| `compass-experiment`                      | checkbox | Experimental combo: Stage C vote at 15° trust tolerance + C′ pair selection (default **off**)                                                                                                    |
| `compass-ab-arm-divider`                  | div      | Divider marking the robust-solver toggle as an A/B arm, **not a compass mechanism**                                                                                                              |
| `compass-consensus-solver-comparison`     | checkbox | Alternative robust-solver comparison arm — plain outlier rejection (default **off**)                                                                                                             |
| `compass-vote-weight`                     | range    | Steady-state compass vote weight 0-1 step 0.05 (default **0.1**; **greyed out unless experiment/Stage C is on** - mirrors `compassStoreOptions`, which only forwards it then)                    |
| `compass-vote-weight-value`               | span     | Display: "0.10"                                                                                                                                                                                  |
| `ar-space-correction-apply`               | checkbox | Apply relocalization corrections of the AR space (default on)                                                                                                                                    |
| `revisit-correction-enabled`              | checkbox | "Correct drift on revisits" (default **off**)                                                                                                                                                    |
| `revisit-alignment-enabled`               | checkbox | GPS alignment on the revisit-corrected odometry (default on)                                                                                                                                     |
| `qr-enabled`                              | checkbox | Toggle live QR detection + RAW recording (default **off**)                                                                                                                                       |
| `qr-use-levels`                           | checkbox | Use what a printed code knows about its place for the positioning (default **off**; disabled while `qr-enabled` is off)                                                                          |
| `qr-interval`                             | range    | QR detection cadence slider — **ms** (50–1000)                                                                                                                                                   |
| `qr-interval-value`                       | span     | Display: "125 ms"                                                                                                                                                                                |
| `qr-capture-size`                         | range    | QR capture long-edge slider — **px** (256–2048)                                                                                                                                                  |
| `qr-capture-size-value`                   | span     | Display: "1024 px"                                                                                                                                                                               |
| `ar-dom-overlay-enabled`                  | checkbox | Crash isolation: request the DOM overlay (default on)                                                                                                                                            |
| `ar-camera-access-enabled`                | checkbox | Crash isolation: request camera access (default on)                                                                                                                                              |
| `ar-depth-sensing-enabled`                | checkbox | Crash isolation: request depth sensing (default on)                                                                                                                                              |
| `ar-css3d-enabled`                        | checkbox | Crash isolation: start the CSS3D renderer (default on)                                                                                                                                           |
| `ar-camera-texture-enabled`               | checkbox | Crash isolation: acquire the camera texture (default on)                                                                                                                                         |
| `ar-chromium-projection-layer-workaround` | checkbox | Workaround for a Chromium crash with camera access: `XRWebGLLayer` in place of `XRProjectionLayer` (default on; needs a reload)                                                                  |
| `btn-ar-minimal-baseline`                 | button   | Unchecks `images-enabled`, `depth-enabled` and the five crash-isolation switches above the workaround                                                                                            |
| `btn-clear-refpoint-cache`                | button   | Clears the reference point cache (the callback given to `initSettingsModal`)                                                                                                                     |
| `build-version-label`                     | span/div | One-line build label for bug reports                                                                                                                                                             |

## Invariants & Assumptions

- The page starts hidden. The start screen opens and closes it: `closeCb` runs when the user leaves
- Leaving drops unsaved changes. Clearing the reference point cache asks first
- The line above the main button counts the unsaved changes; the button says "Save" then, else "Done"
- It works on every device, also one without AR
- Changes are only persisted on Save, not on leaving the page. "Reset to defaults" stores at once. Both hand a copy of the new options to the callback
- Sliders are disabled when their parent toggle is unchecked (`enabledWhen` rules in `OPTION_BINDINGS`)
- Slider min/max/step are applied ONCE at init from the validation constraints — one source of truth, so the UI can never offer a value the validator would clamp away
- Slider inputs that parse non-finite are dropped (never written into the working copy); save-time validation remains the authoritative clamp
- Compass gating (`compassPriorConsumerOn`/`compassExperimentOff` rules): the vote-weight slider is disabled unless the experiment or Stage C is checked; Stage C is disabled while the experiment is on. A greyed-out Stage C **keeps its stored value and both flags keep being persisted/recorded** (keep-value-record-both) - disabling is a UI affordance, never a value change.
- Every slider is covered by the framework's page-wide [`guardSlidersIn(document)`](../../../GpsPlusSlamJs_AppFramework/src/utils/slider-scroll-guard.ts.md), installed once by `main.ts` (it listens in the capture phase, so the binding listener needs no particular registration order). The modal's gesture tests install it the same way. Touch gestures only edit a value on an explicit horizontal drag or a short tap committed on release; a vertical swipe (or a slow press that could start one) scrolls the panel instead. Mouse click-to-set is unchanged.
- Working copy is created on show, cleared on hide
- Callback is invoked only after successful save
- The voxel-size slider operates in **centimetres** for readability, but the stored option (`occupancy.cellSizeM`) is **metres** — the binding's `fromSlider` divides by 100 and `toSlider` multiplies by 100. A unit mismatch here would feed the grid a 100× wrong cell size, so both directions are unit-tested. Changing it takes effect on the next Enter-AR / replay load (the grid reads it at construction), not mid-session. See [recording-options.ts.md](../state/recording-options.ts.md).
- Build version label (`#build-version-label`) is populated during `initSettingsModal()` from `getBuildInfo()`. If metadata is unavailable, the modal logs a warning and shows `Build unavailable` instead of throwing.
- The `occupancy-occluder-radius` slider writes `workingOptions.occupancy.occluderRadiusM`: the camera-local persistent-occluder window, which bounds the occluder mesh for frame rate (default 25 m; `0` renders as "unlimited", the behaviour before the window existed). Applies at the next Enter-AR / replay load like the other occupancy knobs.
- The `frame-tile-max-tiles` slider writes `workingOptions.frameTileDisplay.maxTiles`: the cap on rendered frame tiles, live and in a replay (default 100; `0` renders as the label "unlimited"). The help text says which tiles stay in each: the newest live, the nearest to the current position in a replay. Applies at the next Enter-AR or replay start like the other frame-tile settings.
- The `qr-*` controls write `workingOptions.qr.*` (the recorder's live QR detection). QR is **opt-in** - `qr-enabled` defaults OFF and the interval/capture sliders are disabled until it is checked (mirrors the depth/images gating). `qr-interval` is **ms** and `qr-capture-size` is **px** (both stored as-is, no unit conversion). Read once at the next Enter-AR. See [recording-options.ts.md](../state/recording-options.ts.md) and [qr/wire-qr-recording.ts.md](../qr/wire-qr-recording.ts.md).
- The `viz-*` checkboxes write `workingOptions.visualization.*` (overlays all default ON). They gate **only** what is drawn live during recording - they never change capture, and replay is never gated. The recorder reads them once at the next Enter-AR (`handleEnterAR`), so toggling mid-session has no retroactive effect. Section heading **"Show during recording (3D debug overlays)"** with the note that they only change the live view. Exception: `viz-stats-overlay` (`visualization.statsOverlay`, default **OFF**) shows the Stats.js perf panels and **also applies to replay**; its help text notes the dom-overlay dependency (with `arCrashIsolation.enableDomOverlay` off it cannot composite in AR). See [recording-options.ts.md](../state/recording-options.ts.md).

- The `btn-images-splat-preset` and `btn-images-default-preset` buttons (image section, below the resolution slider) write `images.intervalMs`, `images.resolutionDivisor` and `images.quality` into the working copy; the splat button also raises `images.motionFilter.maxLinearVelocity` to its default when it is lower and never lowers it (a limit below walking pace, about 1.4 m/s, holds most photos back until the filter's timeout, so the interval is never reached), and the restore button leaves that limit alone. Both re-populate the form, like the minimal AR baseline preset; `images.enabled` and the other capture gates stay as the user set them, and both buttons are greyed out while `images-enabled` is unchecked, like the sliders they write (`GATED_ACTION_BUTTONS`, walked by `refreshControlStates`), and nothing is stored until Save, which validates as for a slider change. The preset values are `SPLAT_CAPTURE_IMAGE_PRESET` in [recording-options.ts](../state/recording-options.ts.md); the restore values are the image defaults.
  - The hint `images-splat-preset-hint` gives the cost: images at about four times the default rate at a smaller size, with the recording and the frame tiles growing with the rate. No recording at these settings is measured, so it gives no storage per minute. It also says that the button raises "Max move speed" when that is lower than its default.
  - With "Correct drift on revisits" on, the extra images are recorded but not posted to the revisit worker: the library's client holds a capture that comes sooner than 0.9 times its `minIngestIntervalMs` (1000) after the last one taken, so the correction still takes about one capture a second. The preset changes nothing in the revisit path.

- The `ar-space-correction-apply` checkbox (in the Relocalization section) binds `arSpaceCorrection.applyEnabled`; like the other capture toggles it takes effect at the next Enter AR or replay.
- The `revisit-alignment-enabled` checkbox (same section, default **ON**) binds `revisitCorrection.alignment`: the GPS alignment on the revisit-corrected odometry, applied at the next recording. It switches the alignment only; the frame tiles follow revisit corrections either way (the registry reads `getRevisitCorrectionAt`, which ignores the switch).
- The `revisit-correction-enabled` checkbox (same section, default **OFF**) binds `revisitCorrection.enabled`; read at the next Enter AR. Its help text notes that diagnostics are saved in the recording zip.

## Examples

```typescript
import { initSettingsModal, showSettingsModal } from './settings-modal';

// Initialize with optional change callback
initSettingsModal((options) => {
  console.log('Options saved:', options);
  // Apply new options to capture systems
});

// The start screen calls this when its settings page opens.
showSettingsModal();
```

## Tests

- `settings-modal.test.ts`: unit tests
  - Binding-table completeness: every `OPTION_BINDINGS` id resolves to the right element kind (checkbox/range/select) in production HTML, and every slider has its `${id}-value` label — a typo'd table id fails here instead of shipping a dead control
  - Production HTML validation: modal and button markup from `index.html`
  - The page: show and hide, one group open at a time
  - Form population: checkboxes, sliders, selects (incl. legacy-field migrations)
  - Slider interactions: value updates + label formats on input, plus the touch-gesture trio (a vertical swipe over a slider changes nothing; a sideways drag and a short tap both do)
  - Gaussian splatting capture preset: the button sets the three image fields and nothing else when the move speed limit is at least its default (the rest of the working copy unchanged); a lower limit is raised to the default with the rest of the filter kept, a higher one is never lowered, and the restore button leaves the limit alone; the sliders and labels show the preset ("250 ms", "÷3"), the restore button sets the image defaults back (also straight from stored values, so quality is seen changing), both buttons follow the image switch (also when it is stored off), the hint names the cost and the raised limit, and Save stores the preset unchanged through validation
  - Gating: parent-toggle → sub-control disabling, incl. the compass rules
  - Save/reset/close behavior, that a reset hands the defaults to the callback, the question before clearing the cache and persistence round-trips
  - Build label population and graceful fallback when metadata is unavailable
- `settings-modal.controls.test.ts`: table-driven tests over every control, checked against a list of the intended fields that is independent of `OPTION_BINDINGS`
  - Every input and select of the dialog is bound, and every bound control has a row in the list
  - Every checkbox, slider and select changes exactly its own field, in the working copy and after Save, and shows the stored value when the modal reopens
  - Every slider has its min/max/step and its label text; every choice of a select is stored as it is
  - Edits of all controls together are saved, dropped on close and undone by the reset
  - An unknown blur metric becomes the default one
  - Flipping each gating toggle disables exactly the expected controls; the gates also follow the stored options at opening, greyed-out controls keep their value, and controls with two gates follow both
  - The minimal baseline turns off exactly its seven switches

> Tests use `html-fixtures.ts` to load the actual production HTML from `index.html`, eliminating duplication and ensuring tests fail if the production markup is broken.
