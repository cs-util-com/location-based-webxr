// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { createBurstLabPage } from './burst-lab-page';

/**
 * Wired against the REAL `experimental-burst-photo-lab.html` markup: the
 * element ids are the contract, and the page is used on a phone, where
 * nobody runs the suite.
 */
const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const markup = readFileSync(
  resolve(appRoot, 'experimental-burst-photo-lab.html'),
  'utf8'
);

beforeEach(() => {
  const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(markup)?.[1] ?? '';
  document.body.innerHTML = body.replace(/<script[\s\S]*?<\/script>/gi, '');
  // jsdom has no 2D canvas; the page must cope with that.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

const el = <T extends HTMLElement>(id: string): T => {
  const node = document.getElementById(id);
  if (!node) throw new Error(`#${id} missing`);
  return node as T;
};

function connect() {
  const page = createBurstLabPage(document);
  const calls: string[] = [];
  page.connect({
    toggle: () => {
      calls.push('toggle');
      return Promise.resolve();
    },
    capture: () => calls.push('capture'),
  });
  return { page, calls };
}

describe('the burst lab page', () => {
  // Why this test matters: the overlay root is what WebXR shows over the
  // camera; the capture button outside it could not be pressed in AR.
  it('puts the panel inside the dom-overlay root', () => {
    const { page } = connect();
    expect(page.overlayRoot.id).toBe('bl-overlay');
    expect(page.overlayRoot.contains(el('bl-capture'))).toBe(true);
    expect(page.overlayRoot.contains(el('bl-status'))).toBe(true);
  });

  // Why this test matters: a tap on a button must not reach the AR scene.
  it('keeps taps on the panel from reaching the AR scene', () => {
    connect();
    const event = new Event('beforexrselect', { cancelable: true });
    el('bl-panel').dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  // Why this test matters: the async-UI rule: each step shows its state
  // and no button can be pressed twice while one runs.
  it('labels and enables the buttons per state', () => {
    const { page, calls } = connect();
    const start = el<HTMLButtonElement>('bl-start');
    const capture = el<HTMLButtonElement>('bl-capture');
    const look = () => [
      start.textContent,
      start.disabled,
      capture.textContent,
      capture.disabled,
      el<HTMLSelectElement>('bl-frames').disabled,
    ];
    page.view.setState('idle');
    expect(look()).toEqual(['Start AR', false, 'Capture burst', true, false]);
    page.view.setState('running');
    expect(look()).toEqual(['Stop AR', false, 'Capture burst', false, false]);
    page.view.setState('capturing');
    expect(look()).toEqual(['Stop AR', true, 'Capturing...', true, true]);
    page.view.setState('merging');
    expect(look()).toEqual(['Stop AR', true, 'Merging...', true, true]);
    page.view.setState('unavailable');
    expect(look()).toEqual([
      'AR not available',
      true,
      'Capture burst',
      true,
      false,
    ]);
    page.view.setState('running');
    start.click();
    capture.click();
    expect(calls).toEqual(['toggle', 'capture']);
  });

  // Why this test matters: the settings are the sweep on the phone (burst
  // size, crop, scale); the page must hand over what is selected.
  it('reads the selected settings', () => {
    const { page } = connect();
    expect(page.settings()).toEqual({ frames: 8, cropSize: 512, scale: 1 });
    el<HTMLSelectElement>('bl-frames').value = '16';
    el<HTMLSelectElement>('bl-crop').value = '256';
    el<HTMLSelectElement>('bl-scale').value = '2';
    expect(page.settings()).toEqual({ frames: 16, cropSize: 256, scale: 2 });
  });

  // Why this test matters: the three largest combinations are over the
  // merge's memory budget and could kill the tab on a phone. The page
  // offers only options that stay within it given the other two settings,
  // and frees them again when a smaller setting is picked.
  it('disables the options that would exceed the memory budget', () => {
    connect();
    const disabled = () =>
      ['bl-frames', 'bl-crop', 'bl-scale'].flatMap((id) =>
        [...el<HTMLSelectElement>(id).options]
          .filter((o) => o.disabled)
          .map((o) => `${id}=${o.value}`)
      );
    expect(disabled()).toEqual([]);
    const crop = el<HTMLSelectElement>('bl-crop');
    crop.value = '768';
    crop.dispatchEvent(new Event('change'));
    expect(disabled()).toEqual(['bl-frames=16', 'bl-scale=2']);
    crop.value = '512';
    crop.dispatchEvent(new Event('change'));
    expect(disabled()).toEqual([]);
    const frames = el<HTMLSelectElement>('bl-frames');
    frames.value = '16';
    frames.dispatchEvent(new Event('change'));
    expect(disabled()).toEqual(['bl-crop=768']);
  });

  it('shows errors in the error tone and clears it again', () => {
    const { page } = connect();
    page.view.status('bad', 'error');
    expect(el('bl-status').classList.contains('bl-status-error')).toBe(true);
    page.view.status('fine', 'info');
    expect(el('bl-status').textContent).toBe('fine');
    expect(el('bl-status').classList.contains('bl-status-error')).toBe(false);
  });

  const pixels = {
    data: new Uint8ClampedArray(4 * 4 * 4).fill(9),
    width: 4,
    height: 4,
  };

  // Why this test matters: the result is the point of the page: both
  // pictures drawn at the merge's size and the timing lines.
  it('shows the result: both pictures, the summary lines and the results block', () => {
    const drawn: Array<[number, number, number]> = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      createImageData: (w: number, h: number) => ({
        data: new Uint8ClampedArray(w * h * 4),
        width: w,
        height: h,
      }),
      putImageData: (image: ImageData) =>
        drawn.push([image.width, image.height, image.data[0]!]),
    } as unknown as CanvasRenderingContext2D);
    const { page } = connect();
    expect(el('bl-results').hidden).toBe(true);
    page.view.showResult({
      single: pixels,
      merged: pixels,
      lines: ['a line', 'another'],
    });
    expect(drawn).toEqual([
      [4, 4, 9],
      [4, 4, 9],
    ]);
    expect(el('bl-results').hidden).toBe(false);
    expect(el<HTMLCanvasElement>('bl-merged').width).toBe(4);
    expect(el<HTMLCanvasElement>('bl-single').height).toBe(4);
    expect([...el('bl-summary').children].map((li) => li.textContent)).toEqual([
      'a line',
      'another',
    ]);
  });

  // Why this test matters: a browser that gives no 2D canvas context
  // cannot draw the pictures. Swallowing that showed "Done" over two blank
  // canvases; the view must throw, so the session shows the failure, and
  // keep the results block hidden.
  it('refuses to show a result it cannot draw', () => {
    const { page } = connect();
    expect(() =>
      page.view.showResult({ single: pixels, merged: pixels, lines: ['x'] })
    ).toThrow(/2D canvas context/);
    expect(el('bl-results').hidden).toBe(true);
  });
});
