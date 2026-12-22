/**
 * Table-driven tests for the option controls of settings-modal.ts: which field
 * each control writes and shows, its slider bounds and label, and its gating.
 *
 * Why these tests matter: a control wired to a neighbouring field still looks
 * alive in the dialog and compiles, so only a check of every control against an
 * independent list of the intended fields finds it.
 *
 * @vitest-environment jsdom
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getOptionBindingIdsForTesting,
  getWorkingOptions,
  initSettingsModal,
  showSettingsModal,
} from './settings-modal';
import { loadSettingsTestFixture } from '../test-utils/html-fixtures';
import {
  COMPASS_DEBUG_CONSTRAINTS,
  DEFAULT_RECORDING_OPTIONS,
  DEPTH_CONSTRAINTS,
  FRAME_TILE_DISPLAY_CONSTRAINTS,
  IMAGE_CONSTRAINTS,
  loadRecordingOptions,
  MOTION_FILTER_CONSTRAINTS,
  OCCUPANCY_CONSTRAINTS,
  QR_CONSTRAINTS,
  QUALITY_FILTER_CONSTRAINTS,
} from '../state/recording-options';

/** Control id and the one option field it must write. */
const CHECKBOXES: Record<string, string> = {
  'depth-enabled': 'depth.enabled',
  'depth-rgb': 'depth.rgb',
  'images-enabled': 'images.enabled',
  'images-motion-filter': 'images.motionFilter.enabled',
  'images-quality-filter': 'images.qualityFilter.enabled',
  'ar-dom-overlay-enabled': 'arCrashIsolation.enableDomOverlay',
  'ar-camera-access-enabled': 'arCrashIsolation.enableCameraAccess',
  'ar-depth-sensing-enabled': 'arCrashIsolation.enableDepthSensingFeature',
  'ar-css3d-enabled': 'arCrashIsolation.enableCss3dRenderer',
  'ar-camera-texture-enabled':
    'arCrashIsolation.enableCameraTextureAcquisition',
  'ar-chromium-projection-layer-workaround':
    'arCrashIsolation.applyChromiumProjectionLayerWorkaround',
  'occupancy-live-occlusion': 'occupancy.liveOcclusion',
  'occupancy-persistent-occlusion': 'occupancy.persistentOcclusion',
  'viz-frame-tiles': 'visualization.frameTiles',
  'viz-occupancy-cubes': 'visualization.occupancyCubes',
  'viz-gps-alignment-markers': 'visualization.gpsAlignmentMarkers',
  'viz-compass-cubes': 'visualization.compassCubes',
  'viz-heading-up-map': 'visualization.headingUpMap',
  'viz-stats-overlay': 'visualization.statsOverlay',
  'compass-cold-start-override': 'compassDebug.coldStartOverride',
  'compass-rotation-prior': 'compassDebug.rotationPrior',
  'compass-webxr-consistency': 'compassDebug.webXRConsistency',
  'compass-experiment': 'compassDebug.experiment',
  'compass-consensus-solver-comparison':
    'compassDebug.consensusSolverComparison',
  'ar-space-correction-apply': 'arSpaceCorrection.applyEnabled',
  'revisit-correction-enabled': 'revisitCorrection.enabled',
  'revisit-alignment-enabled': 'revisitCorrection.alignment',
  'qr-enabled': 'qr.enabled',
  'qr-use-levels': 'qr.useLevels',
};

interface SliderCase {
  field: string;
  range: { min: number; max: number; step: number };
  /** The slider position to set, a non-default stop. */
  slider: string;
  /** The expected stored value where it differs from the slider position. */
  model?: number;
  label: string;
}

const SLIDERS: Record<string, SliderCase> = {
  'depth-interval': {
    field: 'depth.intervalMs',
    range: DEPTH_CONSTRAINTS.intervalMs,
    slider: '2000',
    label: '2.0s',
  },
  'depth-grid': {
    field: 'depth.gridSize',
    range: DEPTH_CONSTRAINTS.gridSize,
    slider: '5',
    label: '5×5',
  },
  'images-interval': {
    field: 'images.intervalMs',
    range: IMAGE_CONSTRAINTS.intervalMs,
    slider: '1250',
    label: '1.25s',
  },
  'images-quality': {
    field: 'images.quality',
    range: IMAGE_CONSTRAINTS.quality,
    slider: '0.9',
    label: '90%',
  },
  'images-resolution-divisor': {
    field: 'images.resolutionDivisor',
    range: IMAGE_CONSTRAINTS.resolutionDivisor,
    slider: '4',
    label: '÷4 (quarter)',
  },
  'images-max-angular': {
    field: 'images.motionFilter.maxAngularVelocity',
    range: MOTION_FILTER_CONSTRAINTS.maxAngularVelocity,
    slider: '1.2',
    label: '1.20 rad/s (≈69°/s)',
  },
  'images-max-linear': {
    field: 'images.motionFilter.maxLinearVelocity',
    range: MOTION_FILTER_CONSTRAINTS.maxLinearVelocity,
    slider: '0.8',
    label: '0.80 m/s',
  },
  'images-blur-threshold': {
    field: 'images.qualityFilter.blurRelativeThreshold',
    range: QUALITY_FILTER_CONSTRAINTS.blurRelativeThreshold,
    slider: '0.35',
    label: '0.35 (drop < 35% of median)',
  },
  'images-min-luminance': {
    field: 'images.qualityFilter.minMeanLuminance',
    range: QUALITY_FILTER_CONSTRAINTS.minMeanLuminance,
    slider: '25',
    label: '25 / 255',
  },
  'occupancy-cell-size': {
    field: 'occupancy.cellSizeM',
    // Centimetres on the slider, metres in the option.
    range: { min: 1, max: 20, step: 1 },
    slider: '5',
    model: 0.05,
    label: '5 cm',
  },
  'occupancy-min-confidence': {
    field: 'occupancy.minConfidence',
    range: OCCUPANCY_CONSTRAINTS.minConfidence,
    slider: '6',
    label: '6',
  },
  'occupancy-occluder-radius': {
    field: 'occupancy.occluderRadiusM',
    range: OCCUPANCY_CONSTRAINTS.occluderRadiusM,
    slider: '50',
    label: '50 m',
  },
  'frame-tile-display-divisor': {
    field: 'frameTileDisplay.divisor',
    range: FRAME_TILE_DISPLAY_CONSTRAINTS.divisor,
    slider: '3',
    label: '÷3',
  },
  'frame-tile-max-tiles': {
    field: 'frameTileDisplay.maxTiles',
    range: FRAME_TILE_DISPLAY_CONSTRAINTS.maxTiles,
    slider: '250',
    label: '250',
  },
  'compass-vote-weight': {
    field: 'compassDebug.voteWeight',
    range: COMPASS_DEBUG_CONSTRAINTS.voteWeight,
    slider: '0.3',
    label: '0.30',
  },
  'qr-interval': {
    field: 'qr.intervalMs',
    range: QR_CONSTRAINTS.intervalMs,
    slider: '250',
    label: '250 ms',
  },
  'qr-capture-size': {
    field: 'qr.captureSize',
    range: QR_CONSTRAINTS.captureSize,
    slider: '512',
    label: '512 px',
  },
};

const SELECTS: Record<string, { field: string; value: string }> = {
  'images-blur-metric': {
    field: 'images.qualityFilter.blurMetric',
    value: 'high-frequency-energy-ratio',
  },
  'occupancy-occluder-debug-style': {
    field: 'occupancy.occluderDebugStyle',
    value: 'wireframe',
  },
  'occupancy-occluder-mesh-mode': {
    field: 'occupancy.occluderMeshMode',
    value: 'greedy',
  },
};

/** Flatten nested options to `{ 'group.field': value }`. */
function leaves(node: object, prefix = ''): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(node).flatMap(([key, value]: [string, unknown]) =>
      typeof value === 'object' && value !== null
        ? Object.entries(leaves(value, `${prefix}${key}.`))
        : [[`${prefix}${key}`, value]]
    )
  );
}

/** Every field of `options` that differs from the defaults, with its value. */
function changedFields(options: object | null): Record<string, unknown> {
  const defaults = leaves(DEFAULT_RECORDING_OPTIONS);
  return Object.fromEntries(
    Object.entries(leaves(options ?? {})).filter(
      ([field, value]) => value !== defaults[field]
    )
  );
}

const input = (id: string): HTMLInputElement =>
  document.getElementById(id) as HTMLInputElement;

const labelOf = (id: string): string | null | undefined =>
  document.getElementById(`${id}-value`)?.textContent;

/** Open the dialog on the defaults. */
function openWithDefaults(): void {
  localStorage.clear();
  showSettingsModal();
}

/**
 * Change one control from the defaults. Returns the fields that changed in the
 * working copy and, after Save, in the stored options; the dialog is open again
 * on the stored options afterwards.
 */
function changeAndReopen(id: string, eventName: string, edit: () => void) {
  openWithDefaults();
  edit();
  input(id).dispatchEvent(new Event(eventName));
  const working = changedFields(getWorkingOptions());
  input('btn-settings-save').click();
  const stored = changedFields(loadRecordingOptions());
  reopenOnStoredOptions();
  return { working, stored };
}

/** Show the defaults first, so a control that is not filled is seen stale. */
function reopenOnStoredOptions(): void {
  const saved = Object.entries({ ...localStorage }) as [string, string][];
  openWithDefaults();
  for (const [key, value] of saved) localStorage.setItem(key, value);
  showSettingsModal();
}

describe('settings-modal option controls', () => {
  const onSaved = vi.fn();

  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = loadSettingsTestFixture();
    onSaved.mockClear();
    initSettingsModal(onSaved);
  });

  // Why this test matters: a control added to the dialog without a row here
  // would escape every check below.
  it('has a row for every bound control', () => {
    const ids = (kind: string) =>
      getOptionBindingIdsForTesting()
        .filter((binding) => binding.kind === kind)
        .map((binding) => binding.id)
        .sort();
    expect(ids('checkbox')).toEqual(Object.keys(CHECKBOXES).sort());
    expect(ids('slider')).toEqual(Object.keys(SLIDERS).sort());
    expect(ids('select')).toEqual(Object.keys(SELECTS).sort());
  });

  // Why this test matters: a control in the markup that nothing binds moves
  // under the finger and changes nothing.
  it('binds every input and select of the dialog', () => {
    const onPage = [
      ...document.querySelectorAll(
        '#settings-modal input, #settings-modal select'
      ),
    ].map((el) => el.id);
    expect(onPage.sort()).toEqual(
      getOptionBindingIdsForTesting()
        .map((binding) => binding.id)
        .sort()
    );
  });

  // Why this test matters: a checkbox wired to a sibling flag would switch the
  // wrong feature while looking right in the dialog.
  it('each checkbox writes exactly its field and shows the stored value', () => {
    const defaults = leaves(DEFAULT_RECORDING_OPTIONS);
    for (const [id, field] of Object.entries(CHECKBOXES)) {
      const toggled = !defaults[field];
      const result = changeAndReopen(id, 'change', () => {
        expect(input(id).checked, id).toBe(defaults[field]);
        input(id).checked = toggled;
      });
      const only = { [field]: toggled };
      expect(result, id).toEqual({ working: only, stored: only });
      expect(input(id).checked, id).toBe(toggled);
    }
  });

  // Why this test matters: a slider wired to the wrong field, bounds, unit or
  // label would record with a value the user never chose or never saw.
  it('each slider has its bounds, writes exactly its field and labels it', () => {
    for (const [id, row] of Object.entries(SLIDERS)) {
      const { min, max, step } = input(id);
      expect({ min, max, step }, id).toEqual({
        min: String(row.range.min),
        max: String(row.range.max),
        step: String(row.range.step),
      });

      const result = changeAndReopen(id, 'input', () => {
        input(id).value = row.slider;
      });
      const only = { [row.field]: row.model ?? Number(row.slider) };
      expect(result, id).toEqual({ working: only, stored: only });
      expect(input(id).value, id).toBe(row.slider);
      expect(labelOf(id), id).toBe(row.label);

      // The label must also follow the slider before anything is saved.
      openWithDefaults();
      expect(labelOf(id), id).not.toBe(row.label);
      input(id).value = row.slider;
      input(id).dispatchEvent(new Event('input'));
      expect(labelOf(id), id).toBe(row.label);
    }
  });

  // Why this test matters: a select wired to the wrong field would fake an
  // on-device comparison that never ran.
  it('each select writes exactly its field and shows the stored value', () => {
    for (const [id, { field, value }] of Object.entries(SELECTS)) {
      const result = changeAndReopen(id, 'change', () => {
        input(id).value = value;
      });
      const only = { [field]: value };
      expect(result, id).toEqual({ working: only, stored: only });
      expect(input(id).value, id).toBe(value);
    }
  });

  // Why this test matters: a choice in the markup that the store does not know
  // would be offered and then silently replaced.
  it('stores every choice a select offers as it is', () => {
    for (const [id, { field }] of Object.entries(SELECTS)) {
      const choices = [...input(id).querySelectorAll('option')];
      expect(choices.length, id).toBeGreaterThan(1);
      for (const { value } of choices) {
        openWithDefaults();
        input(id).value = value;
        input(id).dispatchEvent(new Event('change'));
        input('btn-settings-save').click();
        expect(leaves(loadRecordingOptions())[field], id).toBe(value);
      }
    }
  });

  // Why this test matters: edits of several controls share one working copy;
  // one that is lost, kept after a close, or left behind by a reset gives a
  // recording with settings the user did not choose.
  it('saves, drops and resets the edits of all controls together', () => {
    openWithDefaults();
    const shown = () => {
      const controls = [
        ...Object.keys(CHECKBOXES),
        ...Object.keys(SLIDERS),
        ...Object.keys(SELECTS),
      ];
      return controls.map((id) => [
        id,
        input(id).type === 'checkbox' ? input(id).checked : input(id).value,
        input(id).disabled,
        labelOf(id),
      ]);
    };
    const defaults = shown();
    const expected: Record<string, unknown> = {};
    const editAll = () => {
      for (const [id, field] of Object.entries(CHECKBOXES)) {
        input(id).checked = !input(id).checked;
        input(id).dispatchEvent(new Event('change'));
        expected[field] = input(id).checked;
      }
      for (const [id, row] of Object.entries(SLIDERS)) {
        input(id).value = row.slider;
        input(id).dispatchEvent(new Event('input'));
        expected[row.field] = row.model ?? Number(row.slider);
      }
      for (const [id, { field, value }] of Object.entries(SELECTS)) {
        input(id).value = value;
        input(id).dispatchEvent(new Event('change'));
        expected[field] = value;
      }
    };

    editAll();
    input('btn-settings-close').click();
    showSettingsModal();
    expect(shown()).toEqual(defaults);

    editAll();
    const edited = shown();
    input('btn-settings-save').click();
    expect(changedFields(loadRecordingOptions())).toEqual(expected);
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(onSaved).toHaveBeenCalledWith(loadRecordingOptions());
    reopenOnStoredOptions();
    expect(shown()).toEqual(edited);

    input('btn-settings-reset').click();
    expect(shown()).toEqual(defaults);
  });

  // Why this test matters: an id the scorer does not know must never sit in
  // the working copy, which is handed to the save callback as it is.
  it('replaces an unknown blur metric with the default one', () => {
    openWithDefaults();
    const select = input('images-blur-metric');
    select.append(new Option('unknown', 'unknown-metric'));
    select.value = 'unknown-metric';
    select.dispatchEvent(new Event('change'));
    expect(getWorkingOptions()?.images.qualityFilter.blurMetric).toBe(
      'variance-of-laplacian'
    );
  });

  // Why this test matters: a control with a missing or wrong gating rule looks
  // live while nothing reads it, or is greyed out while it is needed.
  it('greys out exactly the controls whose parent toggle is off', () => {
    const qr = ['qr-capture-size', 'qr-interval', 'qr-use-levels'];
    const weight = 'compass-vote-weight';
    const motion = ['images-max-angular', 'images-max-linear'];
    const quality = [
      'images-blur-metric',
      'images-blur-threshold',
      'images-min-luminance',
    ];
    /** The checkbox flipped from the defaults, and all ids then disabled. */
    const expected: Record<string, string[]> = {
      'viz-stats-overlay': [weight, ...qr], // gates nothing: the default state
      'depth-enabled': [
        weight,
        ...qr,
        'depth-grid',
        'depth-interval',
        'depth-rgb',
      ],
      'images-enabled': [
        weight,
        ...qr,
        ...motion,
        ...quality,
        'images-interval',
        'images-motion-filter',
        'images-quality',
        'images-quality-filter',
        'images-resolution-divisor',
      ],
      'images-motion-filter': [weight, ...qr, ...motion],
      'images-quality-filter': [weight, ...qr, ...quality],
      'qr-enabled': [weight],
      'compass-experiment': [...qr, 'compass-rotation-prior'],
      'compass-rotation-prior': qr,
    };
    for (const [id, disabledIds] of Object.entries(expected)) {
      openWithDefaults();
      input(id).checked = !input(id).checked;
      input(id).dispatchEvent(new Event('change'));
      const disabled = getOptionBindingIdsForTesting()
        .map((binding) => binding.id)
        .filter((boundId) => input(boundId).disabled);
      expect(disabled.sort(), id).toEqual([...disabledIds].sort());
    }
  });

  // Why this test matters: the gates are read again at every opening. A gate
  // that acts only when its checkbox is flipped shows live controls for a
  // capture that is stored off, and one that clears what it greys out loses
  // the user's values.
  it('greys out by the stored options at opening, and keeps the greyed-out values', () => {
    openWithDefaults();
    for (const id of ['depth-interval', 'images-max-linear', 'qr-interval']) {
      input(id).value = SLIDERS[id]!.slider;
      input(id).dispatchEvent(new Event('input'));
    }
    for (const id of ['depth-enabled', 'images-enabled']) input(id).click();
    input('btn-settings-save').click();
    reopenOnStoredOptions();
    for (const id of ['depth-interval', 'images-max-linear', 'qr-interval']) {
      expect(input(id).disabled, id).toBe(true);
      expect(input(id).value, id).toBe(SLIDERS[id]!.slider);
      expect(labelOf(id), id).toBe(SLIDERS[id]!.label);
    }
    for (const id of ['depth-enabled', 'images-enabled', 'qr-enabled']) {
      input(id).click();
      expect(input(id).checked, id).toBe(true);
    }
    for (const id of ['depth-interval', 'images-max-linear', 'qr-interval']) {
      expect(input(id).disabled, id).toBe(false);
    }
  });

  // Why this test matters: two gates act on one control here. With only one of
  // them read, a control looks live that nothing uses.
  it('combines the gates of a control that has two', () => {
    const set = (id: string, on: boolean) => {
      input(id).checked = on;
      input(id).dispatchEvent(new Event('change'));
    };
    openWithDefaults();
    for (const a of [false, true]) {
      for (const b of [false, true]) {
        set('images-enabled', a);
        set('images-motion-filter', b);
        set('images-quality-filter', b);
        expect(input('images-max-linear').disabled).toBe(!(a && b));
        expect(input('images-min-luminance').disabled).toBe(!(a && b));
        set('compass-experiment', a);
        set('compass-rotation-prior', b);
        expect(input('compass-vote-weight').disabled).toBe(!(a || b));
      }
    }
  });

  // Why this test matters: the baseline is a tool to isolate a crash; an
  // option it changes besides its seven would blur what caused the crash.
  it('the minimal baseline turns off its seven switches and nothing else', () => {
    openWithDefaults();
    input('btn-ar-minimal-baseline').click();
    const seven = [
      'images-enabled',
      'depth-enabled',
      'ar-dom-overlay-enabled',
      'ar-camera-access-enabled',
      'ar-depth-sensing-enabled',
      'ar-css3d-enabled',
      'ar-camera-texture-enabled',
    ];
    expect(changedFields(getWorkingOptions())).toEqual(
      Object.fromEntries(seven.map((id) => [CHECKBOXES[id]!, false]))
    );
    for (const id of seven) expect(input(id).checked, id).toBe(false);
  });
});
