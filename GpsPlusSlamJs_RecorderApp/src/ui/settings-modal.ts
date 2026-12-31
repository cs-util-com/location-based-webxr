/**
 * Settings - the start screen's page for the recording options. What it shows
 * is the table in `settings-groups.ts`; this file binds it.
 *
 * The option↔DOM wiring is declarative: `OPTION_BINDINGS` maps each form
 * control (by element id) to its `RecordingOptions` field, slider bounds,
 * label formatter and enabled-state rule. `initSettingsModal` binds the table
 * once (element lookup + listener + slider bounds from the validation
 * constraints), and populate/refresh re-read it. Adding an option means adding
 * ONE entry here plus one in `settings-groups.ts`, never a hand-written
 * handler/populate pair.
 * A dead control (typo'd id) is caught by the binding-completeness test.
 */

import {
  loadRecordingOptions,
  saveRecordingOptions,
  resetRecordingOptions,
  DEFAULT_RECORDING_OPTIONS,
  DEPTH_CONSTRAINTS,
  IMAGE_CONSTRAINTS,
  SPLAT_CAPTURE_IMAGE_PRESET,
  MOTION_FILTER_CONSTRAINTS,
  QUALITY_FILTER_CONSTRAINTS,
  OCCUPANCY_CONSTRAINTS,
  FRAME_TILE_DISPLAY_CONSTRAINTS,
  QR_CONSTRAINTS,
  COMPASS_DEBUG_CONSTRAINTS,
  type RecordingOptions,
} from '../state/recording-options';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import { BLUR_METRIC_IDS } from 'gps-plus-slam-app-framework/ar/image-quality';
import { getBuildInfo } from 'gps-plus-slam-app-framework/utils/build-info';
import { showConfirmDialog } from './confirm-dialog';
import { openSettingsGroup, renderSettingsGroups } from './settings-groups';
import { GROUP_SUMMARIES, type SettingsGroupKey } from './settings-summaries';
import {
  el as element,
  fadeEnd,
  pageFrame,
  say,
  type PageFrame,
} from './start-elements';

const log = createLogger('SettingsModal');

// --- Label formatters ---

/**
 * Image-interval display: sub-second values (down to the 250 ms
 * IMAGE_CONSTRAINTS minimum) show exact milliseconds -
 * `(250/1000).toFixed(1)` would render a misleading "0.3s".
 * Values ≥1s use just enough decimals for the 250 ms slider step: one for
 * half-second multiples ("1.5s", "2.0s"), two otherwise ("1.25s", "1.75s") -
 * `toFixed(1)` alone would round 1250 to a misleading "1.3s".
 */
function formatImageInterval(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  const decimals = ms % 500 === 0 ? 1 : 2;
  return `${(ms / 1000).toFixed(decimals)}s`;
}

/** Label for the live frame-tile cap: 0 is the explicit "unlimited". */
function formatMaxTiles(maxTiles: number): string {
  return maxTiles === 0 ? 'unlimited' : String(maxTiles);
}

/** Label for the occluder window: 0 is the explicit "unlimited". */
function formatOccluderRadius(radiusM: number): string {
  return radiusM === 0 ? 'unlimited' : `${radiusM} m`;
}

/**
 * Format the resolution divisor value for display.
 * 1 → "1× (full)", 2 → "÷2 (half)", 4 → "÷4 (quarter)", etc.
 */
function formatResolutionDivisor(divisor: number): string {
  if (divisor <= 1) {
    return '1× (full)';
  }
  if (divisor === 2) {
    return '÷2 (half)';
  }
  if (divisor === 4) {
    return '÷4 (quarter)';
  }
  return `÷${divisor}`;
}

/**
 * Format an angular-velocity threshold (rad/s) for display, adding the
 * equivalent in deg/s in parentheses since degrees-per-second is the more
 * intuitive unit for "how fast am I turning the phone".
 */
function formatAngularVelocity(radPerSec: number): string {
  const degPerSec = Math.round((radPerSec * 180) / Math.PI);
  return `${radPerSec.toFixed(2)} rad/s (≈${degPerSec}°/s)`;
}

/**
 * Format the relative blur threshold `k` (a fraction of the recent sharpness
 * median; a frame is dropped when sharpness < k·median). Higher = stricter
 * (drops more), so label it as the percentage-of-median cutoff.
 */
function formatBlurThreshold(k: number): string {
  return `${k.toFixed(2)} (drop < ${Math.round(k * 100)}% of median)`;
}

/**
 * Format the absolute black cutoff (0–255 mean luma). 0 disables the black
 * check, so call that out.
 */
function formatMinLuminance(luma: number): string {
  const rounded = Math.round(luma);
  return rounded === 0 ? '0 (off)' : `${rounded} / 255`;
}

// --- Binding types and the three control kinds ---

/**
 * Enabled-state rule for a control. Reads the CURRENT DOM state of the
 * controlling checkboxes (not the working copy) — gating must stay evaluable
 * even while the modal is hidden and no working copy exists (pinned by the
 * compass-gating tests), and the DOM mirrors the working copy whenever the
 * modal is open.
 */
type OptionPredicate = () => boolean;

/** A control resolved to its live DOM element. */
interface BoundControl {
  input: HTMLInputElement | HTMLSelectElement;
  /** Push the option's value (and label) into the control. */
  show: (options: RecordingOptions) => void;
  /** Write the control's value into the options. */
  store: (options: RecordingOptions) => void;
}

interface OptionBinding {
  kind: 'checkbox' | 'slider' | 'select';
  id: string;
  enabledWhen?: OptionPredicate;
  /** Null when the element is missing or of the wrong type. */
  resolve: (el: HTMLElement | null) => BoundControl | null;
}

/**
 * Dotted path of every option field whose type is assignable to `V`, so a
 * misspelt field, or one of another type than the control edits, does not
 * compile.
 */
type FieldPath<V, Group = RecordingOptions> = {
  [K in keyof Group & string]: Group[K] extends V
    ? K
    : Group[K] extends object
      ? `${K}.${FieldPath<V, Group[K]>}`
      : never;
}[keyof Group & string];

/** Typed read and write of one option field; `FieldPath` vouches for the casts. */
function fieldAccess<V>(path: FieldPath<V>): {
  get: (options: RecordingOptions) => V;
  set: (options: RecordingOptions, value: V) => void;
} {
  const groups = path.split('.');
  const key = groups.pop() as string;
  const groupIn = (options: RecordingOptions): Record<string, unknown> =>
    groups.reduce<Record<string, unknown>>(
      (node, name) => node[name] as Record<string, unknown>,
      options
    );
  return {
    get: (options) => groupIn(options)[key] as V,
    set: (options, value) => {
      groupIn(options)[key] = value;
    },
  };
}

function checkbox(
  id: string,
  path: FieldPath<boolean>,
  enabledWhen?: OptionPredicate
): OptionBinding {
  const { get, set } = fieldAccess<boolean>(path);
  return {
    kind: 'checkbox',
    id,
    enabledWhen,
    resolve: (el) =>
      el instanceof HTMLInputElement
        ? {
            input: el,
            show: (options) => {
              el.checked = get(options);
            },
            store: (options) => set(options, el.checked),
          }
        : null,
  };
}

interface SliderSettings {
  /**
   * Slider min/max/step, in SLIDER units (after `toSlider`). Sourced from the
   * validation constraints — one source of truth, so the UI can never offer a
   * value the validator would clamp away.
   */
  range: { readonly min: number; readonly max: number; readonly step: number };
  /** Text for the sibling `${id}-value` label, from the MODEL value. */
  format: (model: number) => string;
  enabledWhen?: OptionPredicate;
  /** Model → slider units (e.g. metres → cm). Identity when omitted. */
  toSlider?: (model: number) => number;
  /** Slider → model units. Identity when omitted. */
  fromSlider?: (slider: number) => number;
}

function slider(
  id: string,
  path: FieldPath<number>,
  {
    range,
    format,
    enabledWhen,
    toSlider = (model) => model,
    fromSlider = (value) => value,
  }: SliderSettings
): OptionBinding {
  const { get, set } = fieldAccess<number>(path);
  return {
    kind: 'slider',
    id,
    enabledWhen,
    resolve: (el) => {
      if (!(el instanceof HTMLInputElement)) return null;
      el.min = String(range.min);
      el.max = String(range.max);
      el.step = String(range.step);
      const label = document.getElementById(`${id}-value`);
      const showLabel = (options: RecordingOptions): void => {
        if (label) label.textContent = format(get(options));
      };
      return {
        input: el,
        show: (options) => {
          el.value = String(toSlider(get(options)));
          showLabel(options);
        },
        store: (options) => {
          const value = Number(el.value);
          // Defensive: never write NaN into the working copy.
          if (!Number.isFinite(value)) return;
          set(options, fromSlider(value));
          showLabel(options);
        },
      };
    },
  };
}

/**
 * The stored string is whatever `<option>` value the page offers; save-time
 * validation resolves an unknown one to the field's default. `normalize`
 * replaces it earlier, before it reaches the working copy or the control.
 */
function select(
  id: string,
  path: FieldPath<string | undefined>,
  enabledWhen?: OptionPredicate,
  normalize = (value: string | undefined): string => value ?? ''
): OptionBinding {
  const { get, set } = fieldAccess<string | undefined>(path);
  return {
    kind: 'select',
    id,
    enabledWhen,
    resolve: (el) =>
      el instanceof HTMLSelectElement
        ? {
            input: el,
            show: (options) => {
              el.value = normalize(get(options));
            },
            store: (options) => set(options, normalize(el.value)),
          }
        : null,
  };
}

/**
 * Options persisted before the metric toggle existed may lack `blurMetric`, and
 * an unknown id must not sit in the working copy: both become the default.
 */
function knownBlurMetric(value: string | undefined): string {
  return BLUR_METRIC_IDS.find((id) => id === value) ?? 'variance-of-laplacian';
}

// --- Enabled-state rules ---

/** DOM read for the gating rules; `fallback` applies when the element is absent. */
function isChecked(id: string, fallback: boolean): boolean {
  const el = document.getElementById(id);
  return el instanceof HTMLInputElement ? el.checked : fallback;
}

// Sub-controls grey out while their parent toggle is off.
const depthOn: OptionPredicate = () => isChecked('depth-enabled', true);
const imagesOn: OptionPredicate = () => isChecked('images-enabled', true);
// The motion/quality threshold controls require BOTH capture and their gate on.
const motionGateOn: OptionPredicate = () =>
  imagesOn() && isChecked('images-motion-filter', true);
const qualityGateOn: OptionPredicate = () =>
  imagesOn() && isChecked('images-quality-filter', false);
// QR is opt-in (default off), so its sliders start disabled until enabled.
const qrOn: OptionPredicate = () => isChecked('qr-enabled', false);
// Compass gating:
// - The vote-weight slider is inert unless the experiment or Stage C is on —
//   mirrors `compassStoreOptions`, which only forwards the weight when a
//   rotation prior can consume it.
// - The experiment IMPLIES Stage C (at the 15° trust tolerance), so Stage C
//   greys out while the experiment is on. Its stored value is deliberately
//   KEPT and both flags keep being persisted/recorded (keep-value-record-both).
const compassPriorConsumerOn: OptionPredicate = () =>
  isChecked('compass-experiment', false) ||
  isChecked('compass-rotation-prior', false);
const compassExperimentOff: OptionPredicate = () =>
  !isChecked('compass-experiment', false);

// --- Declarative option↔DOM binding table ---

const OPTION_BINDINGS: readonly OptionBinding[] = [
  // Depth sampling
  checkbox('depth-enabled', 'depth.enabled'),
  slider('depth-interval', 'depth.intervalMs', {
    range: DEPTH_CONSTRAINTS.intervalMs,
    format: (v) => `${(v / 1000).toFixed(1)}s`,
    enabledWhen: depthOn,
  }),
  slider('depth-grid', 'depth.gridSize', {
    range: DEPTH_CONSTRAINTS.gridSize,
    format: (v) => `${v}×${v}`,
    enabledWhen: depthOn,
  }),
  checkbox('depth-rgb', 'depth.rgb', depthOn),

  // Image capture
  checkbox('images-enabled', 'images.enabled'),
  slider('images-interval', 'images.intervalMs', {
    range: IMAGE_CONSTRAINTS.intervalMs,
    format: formatImageInterval,
    enabledWhen: imagesOn,
  }),
  slider('images-quality', 'images.quality', {
    range: IMAGE_CONSTRAINTS.quality,
    format: (v) => `${Math.round(v * 100)}%`,
    enabledWhen: imagesOn,
  }),
  slider('images-resolution-divisor', 'images.resolutionDivisor', {
    range: IMAGE_CONSTRAINTS.resolutionDivisor,
    format: formatResolutionDivisor,
    enabledWhen: imagesOn,
  }),

  // Blurry-frame motion gate. Thresholds are
  // stored in rad/s and m/s (the units the gate compares against), so the
  // slider value IS the stored value.
  checkbox('images-motion-filter', 'images.motionFilter.enabled', imagesOn),
  slider('images-max-angular', 'images.motionFilter.maxAngularVelocity', {
    range: MOTION_FILTER_CONSTRAINTS.maxAngularVelocity,
    format: formatAngularVelocity,
    enabledWhen: motionGateOn,
  }),
  slider('images-max-linear', 'images.motionFilter.maxLinearVelocity', {
    range: MOTION_FILTER_CONSTRAINTS.maxLinearVelocity,
    format: (v) => `${v.toFixed(2)} m/s`,
    enabledWhen: motionGateOn,
  }),

  // Image-quality gate (blur/blackness): thresholds stored exactly as the
  // slider value (a 0–1 fraction for blur, a 0–255 luma cutoff for blackness).
  checkbox('images-quality-filter', 'images.qualityFilter.enabled', imagesOn),
  select(
    'images-blur-metric',
    'images.qualityFilter.blurMetric',
    qualityGateOn,
    knownBlurMetric
  ),
  slider(
    'images-blur-threshold',
    'images.qualityFilter.blurRelativeThreshold',
    {
      range: QUALITY_FILTER_CONSTRAINTS.blurRelativeThreshold,
      format: formatBlurThreshold,
      enabledWhen: qualityGateOn,
    }
  ),
  slider('images-min-luminance', 'images.qualityFilter.minMeanLuminance', {
    range: QUALITY_FILTER_CONSTRAINTS.minMeanLuminance,
    format: formatMinLuminance,
    enabledWhen: qualityGateOn,
  }),

  // AR crash isolation (diagnostic flags)
  checkbox('ar-dom-overlay-enabled', 'arCrashIsolation.enableDomOverlay'),
  checkbox('ar-camera-access-enabled', 'arCrashIsolation.enableCameraAccess'),
  checkbox(
    'ar-depth-sensing-enabled',
    'arCrashIsolation.enableDepthSensingFeature'
  ),
  checkbox('ar-css3d-enabled', 'arCrashIsolation.enableCss3dRenderer'),
  checkbox(
    'ar-camera-texture-enabled',
    'arCrashIsolation.enableCameraTextureAcquisition'
  ),
  checkbox(
    'ar-chromium-projection-layer-workaround',
    'arCrashIsolation.applyChromiumProjectionLayerWorkaround'
  ),

  // Occupancy grid. The voxel-size slider operates in centimetres for
  // readability; the stored option (occupancy.cellSizeM) is metres — a unit
  // mismatch would silently feed the grid a 100× wrong cell size, so both
  // directions are unit-tested.
  slider('occupancy-cell-size', 'occupancy.cellSizeM', {
    range: {
      min: OCCUPANCY_CONSTRAINTS.cellSizeM.min * 100,
      max: OCCUPANCY_CONSTRAINTS.cellSizeM.max * 100,
      step: OCCUPANCY_CONSTRAINTS.cellSizeM.step * 100,
    },
    toSlider: (m) => Math.round(m * 100),
    fromSlider: (cm) => cm / 100,
    format: (m) => `${Math.round(m * 100)} cm`,
  }),
  // Voxel noise filter: minimum observations before a cell is rendered;
  // 1 = unfiltered.
  slider('occupancy-min-confidence', 'occupancy.minConfidence', {
    range: OCCUPANCY_CONSTRAINTS.minConfidence,
    format: (n) => (n === 1 ? '1 (unfiltered)' : String(n)),
  }),
  // Live CPU-depth occluder — live-AR only; applies on the next Enter-AR and
  // composes with the persistent mesh (both can be on).
  checkbox('occupancy-live-occlusion', 'occupancy.liveOcclusion'),
  // Persistent depth-only occlusion mesh — applies on the next Enter-AR /
  // replay load, like the voxel-size knobs.
  checkbox('occupancy-persistent-occlusion', 'occupancy.persistentOcclusion'),
  // Debug-visualization style of the persistent occluder mesh (off / matcap /
  // depth-shaded / wireframe / both). Validated on save — an unknown <option>
  // value resolves to 'off'.
  select('occupancy-occluder-debug-style', 'occupancy.occluderDebugStyle'),
  // Persistent-occluder mesher style (blocky / corner-fit / surface nets) for
  // on-device A/B tests. Validated on save — an unexpected <option> value
  // resolves to the default.
  select('occupancy-occluder-mesh-mode', 'occupancy.occluderMeshMode'),
  // Camera-local occluder window; 0 = unlimited. Applies on the next
  // Enter-AR / replay load.
  slider('occupancy-occluder-radius', 'occupancy.occluderRadiusM', {
    range: OCCUPANCY_CONSTRAINTS.occluderRadiusM,
    format: formatOccluderRadius,
  }),

  // Frame-tile DISPLAY resolution: distinct from the capture
  // images.resolutionDivisor; only downscales the in-AR/replay tile texture to
  // save GPU memory. Reuses the same ÷N label formatter.
  slider('frame-tile-display-divisor', 'frameTileDisplay.divisor', {
    range: FRAME_TILE_DISPLAY_CONSTRAINTS.divisor,
    format: formatResolutionDivisor,
  }),
  // Cap on the frame tiles that hold a picture, live and in a replay.
  slider('frame-tile-max-tiles', 'frameTileDisplay.maxTiles', {
    range: FRAME_TILE_DISPLAY_CONSTRAINTS.maxTiles,
    format: formatMaxTiles,
  }),

  // Live debug-overlay toggles. Each gates only what is drawn live
  // during recording; replay is unaffected. Read once at the next Enter-AR.
  checkbox('viz-frame-tiles', 'visualization.frameTiles'),
  checkbox('viz-occupancy-cubes', 'visualization.occupancyCubes'),
  checkbox('viz-gps-alignment-markers', 'visualization.gpsAlignmentMarkers'),
  checkbox('viz-compass-cubes', 'visualization.compassCubes'),
  checkbox('viz-heading-up-map', 'visualization.headingUpMap'),
  // Stats.js perf panels: unlike its siblings this one also applies to replay.
  checkbox('viz-stats-overlay', 'visualization.statsOverlay'),

  // Compass alignment debug toggles. Feed the absolute-orientation
  // compass into the live GPS alignment; applied on the next session/reload.
  checkbox('compass-cold-start-override', 'compassDebug.coldStartOverride'),
  checkbox(
    'compass-rotation-prior',
    'compassDebug.rotationPrior',
    compassExperimentOff
  ),
  checkbox('compass-webxr-consistency', 'compassDebug.webXRConsistency'),
  // Field-test toggles: experiment combo and the alternative robust-solver
  // comparison arm.
  checkbox('compass-experiment', 'compassDebug.experiment'),
  checkbox(
    'compass-consensus-solver-comparison',
    'compassDebug.consensusSolverComparison'
  ),
  slider('compass-vote-weight', 'compassDebug.voteWeight', {
    range: COMPASS_DEBUG_CONSTRAINTS.voteWeight,
    format: (v) => v.toFixed(2),
    enabledWhen: compassPriorConsumerOn,
  }),

  // AR content correction after a relocalization (default ON). Read once at
  // Enter AR; off stops only the scene correction, never the recording.
  checkbox('ar-space-correction-apply', 'arSpaceCorrection.applyEnabled'),
  // Revisit correction (experimental, default OFF). Read once at Enter AR.
  checkbox('revisit-correction-enabled', 'revisitCorrection.enabled'),
  // The alignment on the revisit-corrected odometry (default ON). Applied
  // at the next recording.
  checkbox('revisit-alignment-enabled', 'revisitCorrection.alignment'),

  // QR detection. Opt-in; the interval + capture sliders are gated on the
  // enabled checkbox (mirrors depth/images).
  checkbox('qr-enabled', 'qr.enabled'),
  checkbox('qr-use-levels', 'qr.useLevels', qrOn),
  slider('qr-interval', 'qr.intervalMs', {
    range: QR_CONSTRAINTS.intervalMs,
    format: (v) => `${v} ms`,
    enabledWhen: qrOn,
  }),
  slider('qr-capture-size', 'qr.captureSize', {
    range: QR_CONSTRAINTS.captureSize,
    format: (v) => `${v} px`,
    enabledWhen: qrOn,
  }),
];

// --- Binding engine ---

/** Resolved controls; rebuilt on every `initSettingsModal`. */
let boundControls: (BoundControl & Pick<OptionBinding, 'enabledWhen'>)[] = [];

/**
 * Look up all bound elements, apply slider bounds, attach listeners. A control
 * whose element is missing or of the wrong type stays inert; the
 * binding-completeness test guards against this in production HTML.
 */
function bindOptionControls(): void {
  boundControls = [];
  for (const { id, kind, enabledWhen, resolve } of OPTION_BINDINGS) {
    const control = resolve(document.getElementById(id));
    if (!control) {
      log.warn(`Settings control #${id} not found in DOM`);
      continue;
    }
    boundControls.push({ ...control, enabledWhen });
    // Sliders update continuously while dragging; checkboxes/selects on commit.
    // A swipe that starts on a slider is kept from editing it by the page-wide
    // slider guard `main.ts` installs; it listens in the capture phase, so this
    // listener needs no particular registration order.
    const eventName = kind === 'slider' ? 'input' : 'change';
    control.input.addEventListener(eventName, () => {
      // No working copy exists while the modal is hidden, but gating always
      // refreshes: it reads the DOM, not the copy.
      if (workingOptions) control.store(workingOptions);
      refreshControlStates();
    });
  }
}

/** The page's own lines, found once: they are written after every step of a
 *  slider. Rebuilt on every `initSettingsModal`. */
let reasons: {
  why: HTMLElement;
  control: HTMLInputElement;
  box: Element | null;
}[] = [];
let summaryLines: {
  line: HTMLElement;
  summary: (options: RecordingOptions) => string;
}[] = [];

function findLines(root: HTMLElement): void {
  reasons = [...root.querySelectorAll<HTMLElement>('[data-why-for]')].flatMap(
    (why) => {
      const control = document.getElementById(why.dataset.whyFor ?? '');
      return control === null
        ? []
        : [
            {
              why,
              control: control as HTMLInputElement,
              box: why.closest('.start-set'),
            },
          ];
    }
  );
  summaryLines = Object.entries(GROUP_SUMMARIES).flatMap(([key, summary]) => {
    const line = root.querySelector<HTMLElement>(
      `[data-act="group:${key}"] div span`
    );
    return line === null ? [] : [{ line, summary }];
  });
}

/** Push `options` into every bound control (values, labels, enabled states). */
function populateForm(options: RecordingOptions): void {
  for (const control of boundControls) control.show(options);
  refreshControlStates();
}

/**
 * Action buttons that follow a parent toggle like the sliders they write. The
 * image presets set three image sliders; with capture off they would change
 * greyed-out values and the recording would hold no images.
 */
const GATED_ACTION_BUTTONS: readonly {
  id: string;
  enabledWhen: OptionPredicate;
}[] = [
  { id: 'btn-images-splat-preset', enabledWhen: imagesOn },
  { id: 'btn-images-default-preset', enabledWhen: imagesOn },
];

/**
 * Re-evaluate every `enabledWhen` rule (bound controls and gated action
 * buttons) against the current DOM state.
 */
function refreshControlStates(): void {
  for (const { input, enabledWhen } of boundControls) {
    if (enabledWhen) {
      input.disabled = !enabledWhen();
    }
  }
  for (const { id, enabledWhen } of GATED_ACTION_BUTTONS) {
    const button = document.getElementById(id);
    if (button instanceof HTMLButtonElement) {
      button.disabled = !enabledWhen();
    }
  }
  refreshWords();
}

const positionOf = (input: HTMLInputElement | HTMLSelectElement): string =>
  input instanceof HTMLInputElement && input.type === 'checkbox'
    ? String(input.checked)
    : input.value;

/** Everything on the page that follows from the controls: the reasons, the
 *  groups' summaries, the hint and the main button. */
function refreshWords(): void {
  if (!frame) return;
  for (const { why, control, box } of reasons) {
    why.hidden = !control.disabled;
    box?.classList.toggle('is-off', control.disabled);
  }
  if (!workingOptions) return;
  for (const { line, summary } of summaryLines) {
    say(line, summary(workingOptions));
  }
  const count = boundControls.filter(
    ({ input }) => positionOf(input) !== savedPositions.get(input)
  ).length;
  say(
    frame.hint,
    count === 0
      ? 'Saved on this phone.'
      : `${count} ${count === 1 ? 'change is' : 'changes are'} not saved yet.`
  );
  say(frame.go, count === 0 ? 'Done' : 'Save');
}

/** What the controls show now is what is stored. */
function rememberSaved(): void {
  savedPositions = new Map(
    boundControls.map(({ input }) => [input, positionOf(input)])
  );
  refreshWords();
}

// --- State ---

/** Current working copy of options (not saved until user clicks Save) */
let workingOptions: RecordingOptions | null = null;

/** Callback to notify when options are saved */
let onOptionsChanged: ((options: RecordingOptions) => void) | null = null;

/** Callback to clear the reference-point cache across all scenarios */
let onClearRefPointCache: (() => void | Promise<void>) | null = null;

/** Leaves the page; the start screen's store says which page is open. */
let onClose: (() => void) | null = null;

/** The page's element and the parts of its frame. */
let modal: HTMLElement | null = null;
let frame: PageFrame | null = null;
let openGroup: SettingsGroupKey | null = null;

/** What each control showed when the options were last loaded or stored. */
let savedPositions = new Map<HTMLElement, string>();

function renderPage(root: HTMLElement): PageFrame {
  const reports = root.querySelector<HTMLElement>('[data-report-switch]');
  const parts = pageFrame(root, 'Settings');
  parts.root.querySelector('.start-back')!.id = 'btn-settings-close';
  parts.go.id = 'btn-settings-save';
  const reset = element('button', 'start-quiet', 'Reset to defaults');
  reset.type = 'button';
  reset.id = 'btn-settings-reset';
  root.append(reset);
  renderSettingsGroups(parts.body, reports);
  parts.body.addEventListener('click', (event) => {
    const head = (event.target as Element).closest<HTMLElement>('[data-act]');
    const key = head?.dataset.act?.slice('group:'.length) as SettingsGroupKey;
    if (!head) return;
    openGroup = openGroup === key ? null : key;
    openSettingsGroup(parts.body, openGroup);
    fadeEnd(parts.body);
  });
  return parts;
}

// --- Initialization ---

/**
 * Initialize the settings modal.
 * Should be called once after DOM is ready.
 *
 * @param changeCallback - Called when options are saved
 * @param clearRefPointCacheCallback - Called once the user confirmed it
 * @param closeCallback - Called when the user leaves the page
 */
export function initSettingsModal(
  changeCallback?: (options: RecordingOptions) => void,
  clearRefPointCacheCallback?: () => void | Promise<void>,
  closeCallback?: () => void
): void {
  onOptionsChanged = changeCallback ?? null;
  onClearRefPointCache = clearRefPointCacheCallback ?? null;
  onClose = closeCallback ?? null;

  modal = document.getElementById('settings-modal');
  if (!modal) {
    log.warn('Settings modal element not found in DOM');
    return;
  }

  frame = renderPage(modal);
  findLines(modal);

  // Option controls: one table drives lookup, listeners, bounds, labels and
  // enabled-state rules (see OPTION_BINDINGS above).
  bindOptionControls();

  // Buttons keep their own wiring: they are actions, not options.
  const onClick = (id: string, handler: () => void): void => {
    document.getElementById(id)?.addEventListener('click', handler);
  };
  onClick('btn-settings-close', leave);
  onClick('btn-settings-save', handleSave);
  onClick('btn-settings-reset', handleReset);
  onClick('btn-ar-minimal-baseline', applyMinimalArBaselinePreset);
  onClick('btn-images-splat-preset', () => {
    applyImageCapturePreset(SPLAT_CAPTURE_IMAGE_PRESET, {
      minMoveSpeedLimit:
        DEFAULT_RECORDING_OPTIONS.images.motionFilter.maxLinearVelocity,
    });
  });
  onClick('btn-images-default-preset', () => {
    applyImageCapturePreset(DEFAULT_RECORDING_OPTIONS.images);
  });
  onClick('btn-clear-refpoint-cache', () => {
    void handleClearRefPointCache();
  });

  // Populate build version label (one-time, build info is constant)
  const buildLabel = document.getElementById('build-version-label');
  if (buildLabel) {
    try {
      const info = getBuildInfo();
      buildLabel.textContent = `${info.appVersion} (${info.commitHash})`;
    } catch (error) {
      buildLabel.textContent = 'Build unavailable';
      log.warn('Build metadata unavailable for settings modal', error);
    }
  }

  log.debug('Settings modal initialized');
}

// --- Show / Hide ---

/**
 * Show the settings modal.
 * Loads current options and populates form.
 */
export function showSettingsModal(): void {
  if (!modal) {
    log.warn('Settings modal not initialized');
    return;
  }

  // `loadRecordingOptions` always returns a freshly built object (validated, or
  // a clone of the defaults), so it is already this modal's private working
  // copy — no extra clone needed before mutating it in place.
  workingOptions = loadRecordingOptions();

  populateForm(workingOptions);
  rememberSaved();
  openGroup = null;
  if (frame) openSettingsGroup(frame.body, null);

  modal.classList.remove('hidden');
  log.debug('Settings modal shown');
}

/**
 * Hide the settings modal.
 * Discards any unsaved changes.
 */
export function hideSettingsModal(): void {
  if (!modal) {
    return;
  }

  modal.classList.add('hidden');
  workingOptions = null;
  log.debug('Settings modal hidden');
}

/**
 * Check if the settings modal is currently visible.
 */
export function isSettingsModalVisible(): boolean {
  return modal !== null && !modal.classList.contains('hidden');
}

// --- Actions ---

function leave(): void {
  hideSettingsModal();
  onClose?.();
}

function handleSave(): void {
  if (!workingOptions) {
    return;
  }

  saveRecordingOptions(workingOptions);
  log.debug('Settings saved:', workingOptions);

  // Notify callback
  if (onOptionsChanged) {
    onOptionsChanged(structuredClone(workingOptions));
  }

  leave();
}

function handleReset(): void {
  workingOptions = resetRecordingOptions();
  populateForm(workingOptions);
  // The defaults are stored at once, so nothing is unsaved after it.
  rememberSaved();
  onOptionsChanged?.(structuredClone(workingOptions));
  log.debug('Settings reset to defaults');
}

async function handleClearRefPointCache(): Promise<void> {
  if (!onClearRefPointCache) {
    log.warn('Clear ref-point cache requested but no callback is wired');
    return;
  }

  const confirmed = await showConfirmDialog({
    message:
      'Clear cached reference points for all scenarios? They will be re-imported from your *.zip recordings the next time a scenario is opened. Observations not yet exported to a zip will be lost.',
    confirmLabel: 'Clear Cache',
    cancelLabel: 'Cancel',
  });

  if (!confirmed) {
    log.debug('User cancelled clearing ref-point cache');
    return;
  }

  try {
    await onClearRefPointCache();
    log.info('Ref-point cache cleared');
  } catch (err) {
    log.error('Failed to clear ref-point cache:', err);
  }
}

function applyMinimalArBaselinePreset(): void {
  if (!workingOptions) {
    return;
  }

  workingOptions.images.enabled = false;
  workingOptions.depth.enabled = false;
  workingOptions.arCrashIsolation.enableDomOverlay = false;
  workingOptions.arCrashIsolation.enableCameraAccess = false;
  workingOptions.arCrashIsolation.enableDepthSensingFeature = false;
  workingOptions.arCrashIsolation.enableCss3dRenderer = false;
  workingOptions.arCrashIsolation.enableCameraTextureAcquisition = false;

  populateForm(workingOptions);
  log.debug('Applied minimal AR baseline preset');
}

/**
 * Write the capture interval, size and quality of an image preset into the
 * working copy and show them on the sliders. With `minMoveSpeedLimit` (m/s)
 * the motion filter's move speed limit is also raised to it when lower,
 * never lowered: a limit below walking pace (about 1.4 m/s) holds most
 * photos back until the filter's timeout, so a fast interval is never
 * reached. The other capture gates and `images.enabled` stay as the user set
 * them. Nothing is saved until Save, which validates as for any slider
 * change.
 */
function applyImageCapturePreset(
  preset: Pick<
    RecordingOptions['images'],
    'intervalMs' | 'resolutionDivisor' | 'quality'
  >,
  { minMoveSpeedLimit = 0 }: { minMoveSpeedLimit?: number } = {}
): void {
  if (!workingOptions) {
    return;
  }

  workingOptions.images.intervalMs = preset.intervalMs;
  workingOptions.images.resolutionDivisor = preset.resolutionDivisor;
  workingOptions.images.quality = preset.quality;
  const { motionFilter } = workingOptions.images;
  motionFilter.maxLinearVelocity = Math.max(
    motionFilter.maxLinearVelocity,
    minMoveSpeedLimit
  );

  populateForm(workingOptions);
}

// --- Exported for testing ---

/**
 * Get the current working options (for testing).
 * Returns null if modal is not shown.
 */
export function getWorkingOptions(): RecordingOptions | null {
  return workingOptions ? structuredClone(workingOptions) : null;
}

/**
 * The shape of every table-bound control (for testing) — lets the
 * binding-completeness test assert each bound id (and each slider's
 * `${id}-value` label) exists in the production HTML, so a typo'd id fails CI
 * as a missing element instead of shipping a silently dead control.
 */
export function getOptionBindingIdsForTesting(): readonly {
  id: string;
  kind: 'checkbox' | 'slider' | 'select';
}[] {
  return OPTION_BINDINGS.map(({ id, kind }) => ({ id, kind }));
}
