/**
 * What the settings page shows, as data: nine groups, each with its controls
 * in order, their names, their help and the reason a control is off. The
 * bindings in `settings-modal.ts` find the controls by the same ids.
 *
 * @see settings-groups.ts.md
 */
import { el, startRow } from './start-elements';
import type { StartIcon } from './start-icons';
import type { SettingsGroupKey } from './settings-summaries';

interface Common {
  readonly id: string;
  readonly name: string;
  readonly help?: string;
  /** What to turn on first, shown while the control is disabled. */
  readonly why?: string;
}
type Item =
  | (Common & { readonly kind: 'tick' | 'range' })
  | (Common & {
      readonly kind: 'pick';
      /** Stored value and its name. */
      readonly list: readonly (readonly [string, string])[];
    })
  | (Common & { readonly kind: 'button' })
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'hit-test' }
  | { readonly kind: 'reports' }
  | { readonly kind: 'version' };

interface SettingsGroup {
  readonly key: SettingsGroupKey;
  readonly mark: StartIcon;
  readonly name: string;
  readonly items: readonly Item[];
}

type Extra = Pick<Common, 'help' | 'why'>;
const tick = (id: string, name: string, extra: Extra = {}): Item => ({
  kind: 'tick',
  id,
  name,
  ...extra,
});
const range = (id: string, name: string, extra: Extra = {}): Item => ({
  kind: 'range',
  id,
  name,
  ...extra,
});
const button = (id: string, name: string, extra: Extra = {}): Item => ({
  kind: 'button',
  id,
  name,
  ...extra,
});
const text = (words: string): Item => ({ kind: 'text', text: words });

const PHOTOS = 'Turn on "Take photos" first.';
const MOTION = 'Turn on "Skip blurry photos (motion)" first.';
const QUALITY = 'Turn on "Skip blurry or black photos (image)" first.';
const DEPTH = 'Turn on "Sample depth points" first.';
const QR = 'Turn on "Find and record QR codes" first.';

const GROUPS: readonly SettingsGroup[] = [
  {
    key: 'photos',
    mark: 'camera',
    name: 'Photos',
    items: [
      button('btn-images-splat-preset', 'Set for Gaussian splatting', {
        why: PHOTOS,
        help: 'About four times as many photos, at a smaller size. The recording grows with it. Also raises "Max move speed" to its default when it is lower.',
      }),
      button('btn-images-default-preset', 'Set back to the usual photos', {
        why: PHOTOS,
      }),
      tick('images-enabled', 'Take photos'),
      range('images-interval', 'Interval', {
        why: PHOTOS,
        help: 'Faster makes bigger recordings without more drift checks.',
      }),
      range('images-quality', 'Quality', { why: PHOTOS }),
      range('images-resolution-divisor', 'Resolution', { why: PHOTOS }),
      tick('images-motion-filter', 'Skip blurry photos (motion)', {
        why: PHOTOS,
      }),
      range('images-max-angular', 'Max rotation speed', { why: MOTION }),
      range('images-max-linear', 'Max move speed', {
        why: MOTION,
        help: 'Lower is stricter: sharper photos, but fewer.',
      }),
      tick('images-quality-filter', 'Skip blurry or black photos (image)', {
        why: PHOTOS,
      }),
      {
        kind: 'pick',
        id: 'images-blur-metric',
        name: 'Blur metric',
        why: QUALITY,
        list: [
          ['variance-of-laplacian', 'Variance of Laplacian (default)'],
          [
            'high-frequency-energy-ratio',
            'High-frequency energy (experimental)',
          ],
        ],
      },
      range('images-blur-threshold', 'Blur sensitivity', { why: QUALITY }),
      range('images-min-luminance', 'Black cutoff', { why: QUALITY }),
      range('frame-tile-display-divisor', 'Display resolution (AR tiles)', {
        help: 'How sharply the floating photos are drawn in AR. The saved photos stay the same.',
      }),
      range('frame-tile-max-tiles', 'Max frame tiles', {
        help: 'Only the newest stay in AR, in a replay the nearest. Unlimited can take gigabytes of memory.',
      }),
    ],
  },
  {
    key: 'depth',
    mark: 'depth',
    name: 'Depth',
    items: [
      tick('depth-enabled', 'Sample depth points'),
      range('depth-interval', 'Interval', { why: DEPTH }),
      range('depth-grid', 'Grid size', { why: DEPTH }),
      tick('depth-rgb', 'Color voxels from the camera', { why: DEPTH }),
    ],
  },
  {
    key: 'grid',
    mark: 'ar',
    name: 'Occupancy grid',
    items: [
      text('Applies the next time you open AR or a replay.'),
      range('occupancy-cell-size', 'Voxel size', {
        help: 'Smaller shows finer detail but is much heavier.',
      }),
      range('occupancy-min-confidence', 'Noise filter (min confidence)', {
        help: 'How often a voxel must be seen before it counts, also in the COLMAP export. Higher hides noise but may drop surfaces seen only briefly.',
      }),
      tick('occupancy-live-occlusion', 'Live depth occluder (experimental)', {
        help: 'Hides virtual things behind the surface the camera sees right now.',
      }),
      tick('occupancy-persistent-occlusion', 'Persistent mesh occluder', {
        help: 'Hides them also behind surfaces you already walked past.',
      }),
      {
        kind: 'pick',
        id: 'occupancy-occluder-mesh-mode',
        name: 'Occluder mesh style',
        help: 'Surface nets hug the floor but can leak at corners. Both kinds of cubes are watertight.',
        list: [
          ['greedy', 'Cubes (blocky)'],
          ['corner-fit', 'Corner-fit cubes (smoothed)'],
          ['smooth', 'Surface nets (smoothest)'],
        ],
      },
      {
        kind: 'pick',
        id: 'occupancy-occluder-debug-style',
        name: 'Occluder debug style',
        help: 'Makes the persistent mesh visible. It still hides things.',
        list: [
          ['off', 'Off'],
          ['matcap', 'Matcap (shiny surface)'],
          ['depth-shaded', 'Depth-shaded (near bright, far dark, rim)'],
          ['wireframe', 'Wireframe (triangulation)'],
          ['depth-shaded-wireframe', 'Depth-shaded and wireframe'],
        ],
      },
      range('occupancy-occluder-radius', 'Occluder radius', {
        help: 'Only surfaces this near hide things. Keeps long walks fast.',
      }),
    ],
  },
  {
    key: 'qr',
    mark: 'code',
    name: 'QR detection',
    items: [
      tick('qr-enabled', 'Find and record QR codes', {
        help: 'Records each code raw and draws an axis and a cube on it. Applies the next time you open AR.',
      }),
      tick('qr-use-levels', 'Use codes to improve this recording', {
        why: QR,
        help: 'Downloads what a printed code knows about its place. Leave it off for recordings you want to analyse later.',
      }),
      range('qr-interval', 'Detection interval', { why: QR }),
      range('qr-capture-size', 'Capture resolution', {
        why: QR,
        help: 'Higher reads smaller codes, but costs more per frame.',
      }),
    ],
  },
  {
    key: 'shown',
    mark: 'eye',
    name: 'Shown while recording',
    items: [
      text(
        'Changes only what is drawn, not the recording. A replay always shows the photos.'
      ),
      tick('viz-frame-tiles', 'Captured photos (3D tiles)'),
      tick('viz-occupancy-cubes', 'Occupancy cubes'),
      tick('viz-gps-alignment-markers', 'GPS and VIO alignment markers'),
      tick('viz-compass-cubes', 'Compass orientation cubes'),
      tick('viz-heading-up-map', 'Turn the small map to my heading'),
      tick('viz-stats-overlay', 'Performance stats, also in a replay', {
        help: 'Needs "Request dom-overlay" under AR trouble.',
      }),
    ],
  },
  {
    key: 'compass',
    mark: 'compass',
    name: 'Compass alignment (debug)',
    items: [
      text(
        'Feeds the compass into the live GPS alignment, from the next session on. For a compass calibration recording, turn Stage 0 and the experiment off.'
      ),
      tick('compass-cold-start-override', 'Stage 0: cold-start override', {
        help: 'Fixes the jumping rotation at the start.',
      }),
      tick('compass-rotation-prior', 'Stage C: steady rotation prior', {
        why: 'Already part of the compass experiment.',
        help: 'A small vote afterwards, only while the compass is trusted.',
      }),
      tick('compass-webxr-consistency', 'Consistency gate', {
        help: 'Trusts the compass less while it drifts against AR.',
      }),
      tick('compass-experiment', 'Compass experiment', {
        help: 'Stage C at 15° tolerance, with pair selection. For field tests.',
      }),
      range('compass-vote-weight', 'Vote weight', {
        why: 'Turn on Stage C or the experiment first.',
        help: '0.10 measured best.',
      }),
      tick('compass-consensus-solver-comparison', 'Robust-solver comparison', {
        help: 'Plain outlier rejection, for A/B tests. Not a compass function.',
      }),
    ],
  },
  {
    key: 'relocalization',
    mark: 'loop',
    name: 'Relocalization',
    items: [
      text('Applies from the next session on.'),
      tick(
        'ar-space-correction-apply',
        'Correct AR content after a relocalization',
        {
          help: 'Markers, tiles and the QR cube move back to their place. Every relocalization is recorded either way.',
        }
      ),
      tick(
        'revisit-correction-enabled',
        'Correct drift on revisits (experimental)',
        {
          help: 'Recognises places you pass again. Needs photos and depth. Its diagnostics are saved in the zip.',
        }
      ),
      tick('revisit-alignment-enabled', 'Align GPS on the corrected path', {
        help: 'Changes nothing while there is no correction.',
      }),
    ],
  },
  {
    key: 'trouble',
    mark: 'tool',
    name: 'AR trouble',
    items: [
      text('Turn parts off to find what crashes.'),
      tick('ar-dom-overlay-enabled', 'Request dom-overlay'),
      tick('ar-camera-access-enabled', 'Request camera-access'),
      tick('ar-depth-sensing-enabled', 'Request depth-sensing'),
      tick('ar-css3d-enabled', 'CSS3D renderer during AR start'),
      tick('ar-camera-texture-enabled', 'Camera texture in each XR frame'),
      tick(
        'ar-chromium-projection-layer-workaround',
        'Chromium camera crash workaround',
        {
          help: 'Uses XRWebGLLayer. May break AR on phones without the crash. Reload the page after a change.',
        }
      ),
      button('btn-ar-minimal-baseline', 'Minimal AR baseline', {
        help: 'Turns off photos, depth and the first five parts above.',
      }),
      { kind: 'hit-test' },
    ],
  },
  {
    key: 'data',
    mark: 'disk',
    name: 'Data on this phone',
    items: [
      button('btn-clear-refpoint-cache', 'Clear reference point cache', {
        help: 'They are read again from your zips when a scenario opens. Points that are in no zip yet are lost.',
      }),
      { kind: 'reports' },
      { kind: 'version' },
    ],
  },
];

function help(words: string | undefined): HTMLElement[] {
  return words === undefined ? [] : [el('p', 'start-help', words)];
}

/** The reason line of a gated control; `settings-modal.ts` shows it. */
function why(item: Common): HTMLElement[] {
  if (item.why === undefined) return [];
  const line = el('span', 'start-why', item.why);
  line.dataset.whyFor = item.id;
  line.hidden = true;
  return [line];
}

function control(item: Item, reports: HTMLElement | null): HTMLElement[] {
  switch (item.kind) {
    case 'text':
      return [el('p', '', item.text)];
    case 'reports':
      return reports === null ? [] : [reports];
    case 'hit-test': {
      const link = el('a', 'start-soft', 'Open the plain AR test page');
      link.href = 'ar-hittest-test.html';
      link.target = '_blank';
      link.rel = 'noopener';
      return [link];
    }
    case 'version': {
      const line = el('p', '', 'Version ');
      // One tap selects it whole, for a bug report.
      const label = el('span', 'select-all');
      label.id = 'build-version-label';
      line.append(label);
      return [line];
    }
    case 'button': {
      const node = el('button', 'start-soft', item.name);
      node.type = 'button';
      node.id = item.id;
      return [node, ...why(item), ...help(item.help)];
    }
    case 'tick': {
      const label = el('label', 'start-set start-tick');
      const words = el('span', '', item.name);
      words.append(...why(item));
      const input = el('input');
      input.type = 'checkbox';
      input.setAttribute('role', 'switch');
      input.id = item.id;
      label.append(words, input);
      return [label, ...help(item.help)];
    }
    case 'range': {
      const label = el('label', 'start-set');
      const line = el('span', 'start-line');
      const value = el('span', 'start-value');
      value.id = `${item.id}-value`;
      line.append(el('span', '', item.name), value);
      const input = el('input');
      input.type = 'range';
      input.id = item.id;
      label.append(line, ...why(item), input);
      return [label, ...help(item.help)];
    }
    case 'pick': {
      const label = el('label', 'start-set', item.name);
      const input = el('select');
      input.id = item.id;
      input.append(
        ...item.list.map(([value, name]) => new Option(name, value))
      );
      label.append(...why(item), input);
      return [label, ...help(item.help)];
    }
  }
}

/** One group: its head opens it, one at a time. */
function groupElement(
  group: SettingsGroup,
  reports: HTMLElement | null
): HTMLElement {
  const box = el('div', 'start-group');
  const head = startRow({
    mark: group.mark,
    name: group.name,
    act: `group:${group.key}`,
    quiet: true,
    arrow: true,
  });
  head.setAttribute('aria-expanded', 'false');
  const inner = el('div', 'start-inner');
  inner.id = `settings-${group.key}`;
  inner.hidden = true;
  head.setAttribute('aria-controls', inner.id);
  inner.append(...group.items.flatMap((item) => control(item, reports)));
  box.append(head, inner);
  return box;
}

/**
 * Fill `body` with every group, all closed. `reports` is the switch for the
 * error reports: `monitor-start.ts` fills it before this page is drawn, so it
 * is moved here and not made here.
 */
export function renderSettingsGroups(
  body: HTMLElement,
  reports: HTMLElement | null = null
): void {
  body.replaceChildren(
    ...GROUPS.map((group) => groupElement(group, reports)),
    el(
      'p',
      'start-help',
      'More photos or depth per second can slow some phones down.'
    )
  );
}

/** Open one group and close the others; null closes all. */
export function openSettingsGroup(
  body: HTMLElement,
  key: SettingsGroupKey | null
): void {
  for (const group of GROUPS) {
    const open = group.key === key;
    body
      .querySelector(`[data-act="group:${group.key}"]`)
      ?.setAttribute('aria-expanded', String(open));
    const inner = body.querySelector<HTMLElement>(`#settings-${group.key}`);
    if (inner) inner.hidden = !open;
  }
}
