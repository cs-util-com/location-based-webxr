# settings-modal.ts

## Purpose

UI component for the settings modal dialog. Allows users to configure recording options (depth sampling, image capture, occupancy, visualization, compass debug, QR, …) with sliders, checkboxes and selects.

## Architecture: declarative option↔DOM binding

The per-control wiring is a data table, `OPTION_BINDINGS` — one entry per form control with its element id, `RecordingOptions` accessors (`get`/`set`), slider `range` (sourced from the validation `*_CONSTRAINTS`, in slider units), optional model↔slider unit conversion (`toSlider`/`fromSlider`, used by the cm↔m voxel size), label `format`, and an `enabledWhen` gating rule. A small engine consumes the table:

- `bindOptionControls()` (from `initSettingsModal`) resolves each entry against the DOM (`instanceof`-checked; a missing/wrong-typed element logs a warning and stays inert), applies slider min/max/step once, and attaches the listener (`input` for sliders, `change` for checkboxes/selects).
- `populateForm(options)` pushes values + labels into every bound control.
- `refreshControlStates()` re-evaluates every `enabledWhen` after any control event and after populate. Gating reads the **DOM state** of the controlling checkboxes (not the working copy) so it stays evaluable while the modal is hidden — pinned by the compass-gating tests.

**Adding an option = one table entry + the HTML** (control + `${id}-value` label for sliders). Never hand-write a handler/populate pair. A typo'd id fails the binding-completeness test (see Tests) instead of shipping a dead control.

## Public API

### Functions

| Function                                 | Input               | Output                     | Description                                       |
| ---------------------------------------- | ------------------- | -------------------------- | ------------------------------------------------- |
| `initSettingsModal(callback?, clearCb?)` | `(options) => void` | `void`                     | Initializes modal, binds the table, wires buttons |
| `showSettingsModal()`                    | -                   | `void`                     | Shows modal, loads current options                |
| `hideSettingsModal()`                    | -                   | `void`                     | Hides modal, discards unsaved changes             |
| `isSettingsModalVisible()`               | -                   | `boolean`                  | Check if modal is currently shown                 |
| `getWorkingOptions()`                    | -                   | `RecordingOptions \| null` | Get current unsaved options (for testing)         |
| `getOptionBindingIdsForTesting()`        | -                   | `{id, kind}[]`             | Table ids/kinds for the binding-completeness test |

> **Note:** HTML markup lives in `index.html`. Tests use `../test-utils/html-fixtures.ts` to load production HTML, ensuring tests always match the actual UI.

### UI Elements Expected

| Element ID                            | Type     | Purpose                                                                                                                                                                                          |
| ------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `settings-modal`                      | div      | Modal container (should have `hidden` class)                                                                                                                                                     |
| `btn-settings`                        | button   | Opens settings modal                                                                                                                                                                             |
| `btn-settings-close`                  | button   | Closes modal without saving                                                                                                                                                                      |
| `btn-settings-save`                   | button   | Saves and closes modal                                                                                                                                                                           |
| `btn-settings-reset`                  | button   | Resets to defaults                                                                                                                                                                               |
| `depth-enabled`                       | checkbox | Toggle depth sampling                                                                                                                                                                            |
| `depth-interval`                      | range    | Depth sample interval slider                                                                                                                                                                     |
| `depth-interval-value`                | span     | Display for interval value                                                                                                                                                                       |
| `depth-grid`                          | range    | Grid size slider                                                                                                                                                                                 |
| `depth-grid-value`                    | span     | Display for grid value                                                                                                                                                                           |
| `depth-rgb`                           | checkbox | Toggle RGB voxel coloring (default on)                                                                                                                                                           |
| `images-enabled`                      | checkbox | Toggle image capture                                                                                                                                                                             |
| `images-interval`                     | range    | Image capture interval slider (250 ms-10 s)                                                                                                                                                      |
| `images-interval-value`               | span     | Display for interval value — "2.0s"/"1.25s" at ≥1 s (two decimals for quarter-second values; `toFixed(1)` would round 1250 → "1.3s"), exact "250 ms" below                                       |
| `images-quality`                      | range    | JPEG quality slider                                                                                                                                                                              |
| `images-quality-value`                | span     | Display for quality value                                                                                                                                                                        |
| `images-resolution-divisor`           | range    | Resolution divisor slider (1=full … 8)                                                                                                                                                           |
| `images-resolution-divisor-value`     | span     | Display: "1× (full)", "÷2 (half)", etc                                                                                                                                                           |
| `btn-images-splat-preset`             | button   | "Capture for Gaussian splatting": sets `images.intervalMs` 250, `resolutionDivisor` 3, `quality` 0.7 (`SPLAT_CAPTURE_IMAGE_PRESET`)                                                              |
| `btn-images-default-preset`           | button   | "Default image capture": sets the same three fields back to `DEFAULT_RECORDING_OPTIONS.images` (1000 ms, 2, 0.7)                                                                                 |
| `images-splat-preset-hint`            | p        | One-line cost hint: images at about four times the rate of the default at a smaller size; the recording and the frame tiles grow with the rate                                                   |
| `images-motion-filter`                | checkbox | Toggle the blurry-frame motion gate (default on; disabled when capture off)                                                                                                                      |
| `images-quality-filter`               | checkbox | Toggle the blur/blackness image-content gate (default **on**; disabled when capture off)                                                                                                         |
| `images-blur-metric`                  | select   | Quality gate: sharpness metric (`variance-of-laplacian` default / `high-frequency-energy-ratio` experimental); membership-validated against `BLUR_METRIC_IDS`; disabled when capture or gate off |
| `images-blur-threshold`               | range    | Quality gate: relative blur sensitivity `k` (`QUALITY_FILTER_CONSTRAINTS.blurRelativeThreshold`); drop a frame when sharpness < k·recent-median; disabled when capture or gate off               |
| `images-blur-threshold-value`         | span     | Display: "0.50 (drop < 50% of median)"                                                                                                                                                           |
| `images-min-luminance`                | range    | Quality gate: absolute black cutoff (0–255 luma, `QUALITY_FILTER_CONSTRAINTS.minMeanLuminance`; 0 = off); disabled when capture or gate off                                                      |
| `images-min-luminance-value`          | span     | Display: "10 / 255" or "0 (off)"                                                                                                                                                                 |
| `images-max-angular`                  | range    | Motion gate: max rotation speed (rad/s, `MOTION_FILTER_CONSTRAINTS`); disabled when capture or gate off                                                                                          |
| `images-max-angular-value`            | span     | Display: "0.60 rad/s (≈34°/s)"                                                                                                                                                                   |
| `images-max-linear`                   | range    | Motion gate: max move speed (m/s); disabled when capture or gate off                                                                                                                             |
| `images-max-linear-value`             | span     | Display: "0.50 m/s"                                                                                                                                                                              |
| `occupancy-cell-size`                 | range    | Voxel size slider — **cm** (1–20)                                                                                                                                                                |
| `occupancy-cell-size-value`           | span     | Display: "16 cm" (default)                                                                                                                                                                       |
| `occupancy-min-confidence`            | range    | Voxel noise filter — min observations to render (1–10)                                                                                                                                           |
| `occupancy-min-confidence-value`      | span     | Display: count, or "1 (unfiltered)"                                                                                                                                                              |
| `viz-frame-tiles`                     | checkbox | Live overlay: captured camera frames (default on)                                                                                                                                                |
| `viz-occupancy-cubes`                 | checkbox | Live overlay: occupancy depth cubes (default on)                                                                                                                                                 |
| `viz-gps-alignment-markers`           | checkbox | Live overlay: GPS+VIO alignment spheres (default on)                                                                                                                                             |
| `viz-compass-cubes`                   | checkbox | Live overlay: compass orientation cubes (default on)                                                                                                                                             |
| `viz-heading-up-map`                  | checkbox | Rotate the live minimap to the user's heading (heading-up) instead of north-up (default on; live-only)                                                                                           |
| `viz-stats-overlay`                   | checkbox | Stats.js performance panels (FPS / frame ms / MB; default **off**; also applies to replay — see the group note below)                                                                            |
| `compass-cold-start-override`         | checkbox | Compass Stage 0 — cold-start yaw override (default **on**)                                                                                                                                       |
| `compass-rotation-prior`              | checkbox | Compass Stage C — trust-machine-gated rotation prior (default **off**; **greyed out while the experiment is on** — implied at 15° tolerance, stored value kept and still recorded)               |
| `compass-webxr-consistency`           | checkbox | "Consistency gate" - compass↔WebXR drift health factor (default **off**; label deliberately avoids the word "trust", which is reserved for the compass↔GPS trust machine)                        |
| `compass-experiment`                  | checkbox | Experimental combo: Stage C vote at 15° trust tolerance + C′ pair selection (default **off**)                                                                                                    |
| `compass-ab-arm-divider`              | div      | Divider marking the robust-solver toggle as an A/B arm, **not a compass mechanism**                                                                                                              |
| `compass-consensus-solver-comparison` | checkbox | Alternative robust-solver comparison arm — plain outlier rejection (default **off**)                                                                                                             |
| `compass-vote-weight`                 | range    | Steady-state compass vote weight 0-1 step 0.05 (default **0.1**; **greyed out unless experiment/Stage C is on** - mirrors `compassStoreOptions`, which only forwards it then)                    |
| `compass-vote-weight-value`           | span     | Display: "0.10"                                                                                                                                                                                  |
| `qr-enabled`                          | checkbox | Toggle live QR detection + RAW recording (default **off**)                                                                                                                                       |
| `qr-interval`                         | range    | QR detection cadence slider — **ms** (50–1000)                                                                                                                                                   |
| `qr-interval-value`                   | span     | Display: "125 ms"                                                                                                                                                                                |
| `qr-capture-size`                     | range    | QR capture long-edge slider — **px** (256–2048)                                                                                                                                                  |
| `qr-capture-size-value`               | span     | Display: "1024 px"                                                                                                                                                                               |
| `build-version-label`                 | span/div | One-line build label for bug reports                                                                                                                                                             |

## Invariants & Assumptions

- Modal starts with `hidden` class applied
- Changes are only persisted on Save, not on close/backdrop click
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
- The `frame-tile-max-tiles` slider writes `workingOptions.frameTileDisplay.maxTiles`: the **live-only** FIFO cap on rendered frame tiles (default 100; `0` renders as the label "unlimited"). Replay is never capped (full-path coverage auditing) - the help text says so. Applies at the next Enter-AR like the other frame-tile settings.
- The `qr-*` controls write `workingOptions.qr.*` (the recorder's live QR detection). QR is **opt-in** - `qr-enabled` defaults OFF and the interval/capture sliders are disabled until it is checked (mirrors the depth/images gating). `qr-interval` is **ms** and `qr-capture-size` is **px** (both stored as-is, no unit conversion). Read once at the next Enter-AR. See [recording-options.ts.md](../state/recording-options.ts.md) and [qr/wire-qr-recording.ts.md](../qr/wire-qr-recording.ts.md).
- The `viz-*` checkboxes write `workingOptions.visualization.*` (overlays all default ON). They gate **only** what is drawn live during recording - they never change capture, and replay is never gated. The recorder reads them once at the next Enter-AR (`handleEnterAR`), so toggling mid-session has no retroactive effect. Section heading **"Show during recording (3D debug overlays)"** with the note that they only change the live view. Exception: `viz-stats-overlay` (`visualization.statsOverlay`, default **OFF**) shows the Stats.js perf panels and **also applies to replay**; its help text notes the dom-overlay dependency (with `arCrashIsolation.enableDomOverlay` off it cannot composite in AR). See [recording-options.ts.md](../state/recording-options.ts.md).

- The `btn-images-splat-preset` and `btn-images-default-preset` buttons (image section, below the resolution slider) write only `images.intervalMs`, `images.resolutionDivisor` and `images.quality` into the working copy and re-populate the form, like the minimal AR baseline preset; `images.enabled` and the capture gates stay as the user set them, and both buttons are greyed out while `images-enabled` is unchecked, like the sliders they write (`GATED_ACTION_BUTTONS`, walked by `refreshControlStates`), and nothing is stored until Save, which validates as for a slider change. The preset values are `SPLAT_CAPTURE_IMAGE_PRESET` in [recording-options.ts](../state/recording-options.ts.md); the restore values are the image defaults.
  - The hint `images-splat-preset-hint` gives the cost: images at about four times the default rate at a smaller size, with the recording and the frame tiles growing with the rate. No recording at these settings is measured, so it gives no storage per minute.
  - With "Correct drift on revisits" on, the extra images are recorded but not posted to the revisit worker: the library's client holds a capture that comes sooner than 0.9 times its `minIngestIntervalMs` (1000) after the last one taken, so the correction still takes about one capture a second. The preset changes nothing in the revisit path.

- The `ar-space-correction-apply` checkbox (in the Relocalization section) binds `arSpaceCorrection.applyEnabled`; like the other capture toggles it takes effect at the next Enter AR or replay.
- The `revisit-alignment-enabled` checkbox (same section, default **ON**) binds `revisitCorrection.alignment`: the GPS alignment on the revisit-corrected odometry, applied at the next recording. It switches the alignment only; the frame tiles follow revisit corrections either way (the registry reads `getRevisitCorrectionAt`, which ignores the switch).
- The `revisit-correction-enabled` checkbox (same section, default **OFF**) binds `revisitCorrection.enabled`; read at the next Enter AR. Its help text points to the HUD menu's Copy revisit correction log entry ([hud-menu-items.ts.md](hud-menu-items.ts.md)); this module has no copy button.

## Examples

```typescript
import { initSettingsModal, showSettingsModal } from './settings-modal';

// Initialize with optional change callback
initSettingsModal((options) => {
  console.log('Options saved:', options);
  // Apply new options to capture systems
});

// Open modal (e.g., from a button click)
document
  .getElementById('btn-settings')
  .addEventListener('click', showSettingsModal);
```

## Tests

- `settings-modal.test.ts`: 136 unit tests
  - Binding-table completeness: every `OPTION_BINDINGS` id resolves to the right element kind (checkbox/range/select) in production HTML, and every slider has its `${id}-value` label — a typo'd table id fails here instead of shipping a dead control
  - Production HTML validation: modal and button markup from `index.html`
  - Modal visibility: show/hide behavior
  - Form population: checkboxes, sliders, selects (incl. legacy-field migrations)
  - Slider interactions: value updates + label formats on input, plus the touch-gesture trio (a vertical swipe over a slider changes nothing; a sideways drag and a short tap both do)
  - Gaussian splatting capture preset: the button sets exactly the three image fields (the rest of the working copy unchanged), the sliders and labels show them ("250 ms", "÷3"), the restore button sets the image defaults back (also straight from stored values, so quality is seen changing), both buttons follow the image switch (also when it is stored off), the hint names the cost, and Save stores the preset unchanged through validation
  - Gating: parent-toggle → sub-control disabling, incl. the compass rules
  - Save/reset/close behavior and persistence round-trips
  - Build label population and graceful fallback when metadata is unavailable

> Tests use `html-fixtures.ts` to load the actual production HTML from `index.html`, eliminating duplication and ensuring tests fail if the production markup is broken.
