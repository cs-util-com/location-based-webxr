/**
 * DOM side of `experimental-burst-photo-lab.html` (EXPERIMENTAL): the
 * buttons, the settings, the status line and the result (two canvases and
 * the summary lines). Builds the view the session module talks to.
 *
 * Sidecar: `burst-lab-page.ts.md`.
 */

import { withinLabBudget, type LabMergeResult } from './burst-lab-burst';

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
}

export interface BurstLabView {
  status(text: string, tone: 'info' | 'error'): void;
  setState(state: LabState): void;
  showResult(result: LabMergeResult): void;
}

interface BurstLabControls {
  toggle(): Promise<void>;
  capture(): void;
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
  const selects = ['bl-frames', 'bl-crop', 'bl-scale'].map((id) =>
    byId<HTMLSelectElement>(doc, id)
  );
  const [frames, crop, scale] = selects as [
    HTMLSelectElement,
    HTMLSelectElement,
    HTMLSelectElement,
  ];
  const status = byId(doc, 'bl-status');
  const results = byId(doc, 'bl-results');
  const summary = byId(doc, 'bl-summary');
  const single = byId<HTMLCanvasElement>(doc, 'bl-single');
  const merged = byId<HTMLCanvasElement>(doc, 'bl-merged');

  const settings = (): LabSettings => ({
    frames: Number(frames.value),
    cropSize: Number(crop.value),
    scale: Number(scale.value),
  });
  const keys = ['frames', 'cropSize', 'scale'] as const;
  /** Offer only the options that keep the merge within its memory budget. */
  const applyBudget = () => {
    const current = settings();
    selects.forEach((select, i) => {
      for (const option of select.options) {
        option.disabled = !withinLabBudget({
          ...current,
          [keys[i]!]: Number(option.value),
        });
      }
    });
  };
  for (const select of selects) select.addEventListener('change', applyBudget);
  applyBudget();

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
      for (const select of selects) select.disabled = !settingsOn;
    },
    showResult(result) {
      draw(single, result.single);
      draw(merged, result.merged);
      summary.replaceChildren(
        ...result.lines.map((line) => {
          const item = doc.createElement('li');
          item.textContent = line;
          return item;
        })
      );
      results.hidden = false;
    },
  };

  return {
    view,
    overlayRoot,
    settings,
    connect(controls) {
      start.addEventListener('click', () => void controls.toggle());
      capture.addEventListener('click', () => controls.capture());
    },
  };
}
