/**
 * DOM side of `experimental-burst-photo-lab.html` (EXPERIMENTAL): the
 * buttons, the settings, the status line, the 1:1 scrollable result viewer
 * with zoom and in-place single/merge toggle, and the Save burst button.
 * Builds the view the session module talks to.
 *
 * Sidecar: `burst-lab-page.ts.md`.
 */

import {
  withinLabBudget,
  type LabMergeMethod,
  type LabMergeResult,
} from './burst-lab-burst';

export type LabState =
  | 'checking'
  | 'unavailable'
  | 'idle'
  | 'starting'
  | 'running'
  | 'capturing'
  | 'merging';

export interface LabSettings {
  readonly frames: number;
  readonly cropSize: number;
  readonly scale: number;
  readonly spacingMs: number;
  /** The merge at 1x; 2x always runs drizzle. */
  readonly merge: LabMergeMethod;
}

export interface BurstLabView {
  status(text: string, tone: 'info' | 'error'): void;
  setState(state: LabState): void;
  showResult(result: LabMergeResult): void;
  setSaving(saving: boolean): void;
}

interface BurstLabControls {
  toggle(): Promise<void>;
  capture(): void;
  save(): Promise<void>;
}

export interface BurstLabPage {
  readonly view: BurstLabView;
  /** The element WebXR's dom-overlay shows over the camera image. */
  readonly overlayRoot: HTMLElement;
  settings(): LabSettings;
  connect(controls: BurstLabControls): void;
}

/** Per state: start label, start enabled, capture label, capture enabled, settings enabled. */
const STATES: Record<
  LabState,
  readonly [string, boolean, string, boolean, boolean]
> = {
  checking: ['Start AR', false, 'Capture burst', false, true],
  unavailable: ['AR not available', false, 'Capture burst', false, true],
  idle: ['Start AR', true, 'Capture burst', false, true],
  starting: ['Starting AR...', false, 'Capture burst', false, true],
  running: ['Stop AR', true, 'Capture burst', true, true],
  capturing: ['Stop AR', false, 'Capturing...', false, false],
  merging: ['Stop AR', false, 'Merging...', false, false],
};

function byId<T extends HTMLElement>(doc: Document, id: string): T {
  const node = doc.getElementById(id);
  if (node === null) {
    throw new Error(`#${id} missing from experimental-burst-photo-lab.html`);
  }
  return node as T;
}

/** Throws when the browser gives no 2D context: blank canvases would pass for a result. */
function draw(
  canvas: HTMLCanvasElement,
  pixels: LabMergeResult['merged']
): void {
  canvas.width = pixels.width;
  canvas.height = pixels.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error(
      'this browser gave no 2D canvas context, so the result cannot be drawn'
    );
  }
  const image = ctx.createImageData(pixels.width, pixels.height);
  image.data.set(pixels.data);
  ctx.putImageData(image, 0, 0);
}

export function createBurstLabPage(doc: Document): BurstLabPage {
  const overlayRoot = byId(doc, 'bl-overlay');
  const panel = byId(doc, 'bl-panel');
  const start = byId<HTMLButtonElement>(doc, 'bl-start');
  const capture = byId<HTMLButtonElement>(doc, 'bl-capture');
  const budgetSelects = ['bl-frames', 'bl-crop', 'bl-scale'].map((id) =>
    byId<HTMLSelectElement>(doc, id)
  );
  const [frames, crop, scale] = budgetSelects as [
    HTMLSelectElement,
    HTMLSelectElement,
    HTMLSelectElement,
  ];
  const spacing = byId<HTMLSelectElement>(doc, 'bl-spacing');
  const mergeSelect = byId<HTMLSelectElement>(doc, 'bl-merge');
  const allSelects = [...budgetSelects, spacing, mergeSelect];
  const status = byId(doc, 'bl-status');
  const results = byId(doc, 'bl-results');
  const summary = byId(doc, 'bl-summary');
  const toggleView = byId<HTMLButtonElement>(doc, 'bl-toggle-view');
  const zoom = byId<HTMLSelectElement>(doc, 'bl-zoom');
  const save = byId<HTMLButtonElement>(doc, 'bl-save');
  const single = byId<HTMLCanvasElement>(doc, 'bl-single');
  const merged = byId<HTMLCanvasElement>(doc, 'bl-merged');

  let showing: 'merged' | 'single' = 'merged';
  let hasResult = false;
  let saving = false;
  let busy = false;
  let resultWidth = 0;
  let resultHeight = 0;

  const settings = (): LabSettings => ({
    frames: Number(frames.value),
    cropSize: Number(crop.value),
    scale: Number(scale.value),
    spacingMs: Number(spacing.value),
    merge: mergeSelect.value === 'drizzle' ? 'drizzle' : 'robust',
  });

  const budgetKeys = ['frames', 'cropSize', 'scale'] as const;
  /** Offer only the options that keep the merge within its memory budget. */
  const applyBudget = () => {
    const current = settings();
    budgetSelects.forEach((select, i) => {
      for (const option of select.options) {
        option.disabled = !withinLabBudget({
          ...current,
          [budgetKeys[i]!]: Number(option.value),
        });
      }
    });
  };
  for (const select of budgetSelects) {
    select.addEventListener('change', applyBudget);
  }
  applyBudget();

  const applyZoom = () => {
    if (resultWidth === 0 || resultHeight === 0) return;
    const factor = Number(zoom.value) || 1;
    const w = `${resultWidth * factor}px`;
    const h = `${resultHeight * factor}px`;
    single.style.width = w;
    single.style.height = h;
    merged.style.width = w;
    merged.style.height = h;
  };
  zoom.addEventListener('change', applyZoom);

  /** Both canvases share one CSS size, so the flip shows the same scene pixels in place. */
  const applyShowing = () => {
    merged.hidden = showing !== 'merged';
    single.hidden = showing !== 'single';
    toggleView.textContent =
      showing === 'merged'
        ? 'Showing: Merged (show Single)'
        : 'Showing: Single (show Merged)';
  };
  toggleView.addEventListener('click', () => {
    showing = showing === 'merged' ? 'single' : 'merged';
    applyShowing();
  });

  const syncSaveButton = () => {
    save.textContent = saving ? 'Saving...' : 'Save burst';
    save.disabled = !hasResult || saving || busy;
  };

  // A tap on the panel is a button press, not a select in the AR scene.
  panel.addEventListener('beforexrselect', (event) => event.preventDefault());

  const view: BurstLabView = {
    status(text, tone) {
      status.textContent = text;
      status.classList.toggle('bl-status-error', tone === 'error');
    },
    setState(state) {
      const [startLabel, startOn, captureLabel, captureOn, settingsOn] =
        STATES[state];
      start.textContent = startLabel;
      start.disabled = !startOn;
      capture.textContent = captureLabel;
      capture.disabled = !captureOn;
      for (const select of allSelects) select.disabled = !settingsOn;
      busy = state === 'capturing' || state === 'merging';
      syncSaveButton();
    },
    showResult(result) {
      draw(single, result.single);
      draw(merged, result.merged);
      resultWidth = result.merged.width;
      resultHeight = result.merged.height;
      applyZoom();
      showing = 'merged';
      applyShowing();
      summary.replaceChildren(
        ...result.lines.map((line) => {
          const item = doc.createElement('li');
          item.textContent = line;
          return item;
        })
      );
      hasResult = true;
      syncSaveButton();
      results.hidden = false;
    },
    setSaving(next) {
      saving = next;
      syncSaveButton();
    },
  };

  return {
    view,
    overlayRoot,
    settings,
    connect(controls) {
      start.addEventListener('click', () => void controls.toggle());
      capture.addEventListener('click', () => controls.capture());
      save.addEventListener('click', () => void controls.save());
    },
  };
}
