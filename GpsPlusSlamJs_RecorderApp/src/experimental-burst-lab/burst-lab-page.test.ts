// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import type { LabMergeResult } from './burst-lab-burst';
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
  // jsdom has no 2D canvas; a test that draws stubs one.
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
    save: () => {
      calls.push('save');
      return Promise.resolve();
    },
  });
  return { page, calls };
}

function stubCanvas2d() {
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
  return drawn;
}

const pixels = {
  data: new Uint8ClampedArray(4 * 4 * 4).fill(9),
  width: 4,
  height: 4,
};

function fakeResult(
  lines: readonly string[] = ['a line', 'another']
): LabMergeResult {
  return {
    single: pixels,
    merged: pixels,
    reference: 0,
    method: 'robust',
    frames: [],
    diagnostics: {
      timing: { spanMs: 0, meanGapMs: 0, maxGapMs: 0, skippedDuplicates: 0 },
      frameDiff: { perFrame: [], min: 0, max: 0 },
      shiftSpread: { spreadX: 0, spreadY: 0 },
      quality: {
        noiseSingle: 4,
        noiseMerged: 2,
        noiseReduction: 2,
        edgeWidthSingle: 2,
        edgeWidthMerged: 2,
        edgeWidthChange: 0,
        edgePairs: 3,
        edgesLost: 0,
        edgeWidthChangeUnsharpened: 0,
        edgePairsUnsharpened: 0,
      },
      gate: 'merged',
      sharpened: false,
      stagesMs: { total: 1 },
    },
    lines,
  };
}

describe('the burst lab page', () => {
  // Why this test matters: user-scalable=no stopped testers from pinch-zooming
  // the result on a phone.
  it('omits user-scalable=no from the viewport meta', () => {
    const meta = /<meta[^>]*name="viewport"[^>]*>/i.exec(markup)?.[0] ?? '';
    expect(meta).toContain('width=device-width');
    expect(meta).not.toMatch(/user-scalable\s*=\s*no/i);
  });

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
      el<HTMLSelectElement>('bl-spacing').disabled,
    ];
    page.view.setState('idle');
    expect(look()).toEqual([
      'Start AR',
      false,
      'Capture burst',
      true,
      false,
      false,
    ]);
    page.view.setState('running');
    expect(look()).toEqual([
      'Stop AR',
      false,
      'Capture burst',
      false,
      false,
      false,
    ]);
    page.view.setState('capturing');
    expect(look()).toEqual(['Stop AR', true, 'Capturing...', true, true, true]);
    page.view.setState('merging');
    expect(look()).toEqual(['Stop AR', true, 'Merging...', true, true, true]);
    page.view.setState('unavailable');
    expect(look()).toEqual([
      'AR not available',
      true,
      'Capture burst',
      true,
      false,
      false,
    ]);
    page.view.setState('running');
    start.click();
    capture.click();
    expect(calls).toEqual(['toggle', 'capture']);
  });

  // Why this test matters: the settings are the sweep on the phone (burst
  // size, crop, scale, frame spacing, method at 1x); the page must default
  // to the whole WebXR camera image (what the multi-frame merge will
  // read), keep the square crops as faster choices, default spacing to
  // 100 ms and the method to the denoised single frame (the robust merge
  // failed on a dark burst where the single frame passed), offer the
  // robust merge beside it, and hand over whatever the tester picks.
  it('reads the selected settings including frame spacing and merge', () => {
    const { page } = connect();
    expect(page.settings()).toEqual({
      frames: 8,
      cropSize: 'whole',
      scale: 1,
      spacingMs: 100,
      merge: 'denoise',
    });
    expect(
      [...el<HTMLSelectElement>('bl-spacing').options].map((o) => o.value)
    ).toEqual(['0', '50', '100', '200']);
    expect(
      [...el<HTMLSelectElement>('bl-merge').options].map((o) => o.value)
    ).toEqual(['denoise', 'robust']);
    expect(
      [...el<HTMLSelectElement>('bl-crop').options].map((o) => o.value)
    ).toEqual(['whole', '256', '512', '768']);
    el<HTMLSelectElement>('bl-frames').value = '16';
    el<HTMLSelectElement>('bl-crop').value = '256';
    el<HTMLSelectElement>('bl-scale').value = '2';
    el<HTMLSelectElement>('bl-spacing').value = '200';
    el<HTMLSelectElement>('bl-merge').value = 'robust';
    expect(page.settings()).toEqual({
      frames: 16,
      cropSize: 256,
      scale: 2,
      spacingMs: 200,
      merge: 'robust',
    });
  });

  // Why this test matters: a setting changed mid-capture would label the
  // burst with a merge that did not run; the merge select locks with the
  // others while the page is busy.
  it('locks the merge select while capturing', () => {
    const { page } = connect();
    page.view.setState('capturing');
    expect(el<HTMLSelectElement>('bl-merge').disabled).toBe(true);
    page.view.setState('idle');
    expect(el<HTMLSelectElement>('bl-merge').disabled).toBe(false);
  });

  // Why this test matters: some combinations are over the merge's memory
  // budget and could kill the tab on a phone. The page offers only options
  // that stay within it given the other settings, says why the others are
  // off, and frees them again when a smaller setting is picked. At the
  // whole-frame default the denoised single frame still runs; the robust
  // merge and 2x are off.
  it('disables the options that would exceed the memory budget and says why', () => {
    connect();
    const disabled = () =>
      ['bl-frames', 'bl-crop', 'bl-scale', 'bl-merge'].flatMap((id) =>
        [...el<HTMLSelectElement>(id).options]
          .filter((o) => o.disabled)
          .map((o) => `${id}=${o.value}`)
      );
    const note = el('bl-budget');
    expect(disabled()).toEqual(['bl-scale=2', 'bl-merge=robust']);
    expect(note.hidden).toBe(false);
    expect(note.textContent).toContain('300 MB');
    expect(note.textContent).toMatch(/2x \(detail\): about \d+ MB/);
    expect(note.textContent).toMatch(
      /Robust merge \(trimmed mean\): about \d+ MB/
    );
    const change = (id: string, value: string) => {
      const select = el<HTMLSelectElement>(id);
      select.value = value;
      select.dispatchEvent(new Event('change'));
    };
    change('bl-crop', '512');
    expect(disabled()).toEqual([]);
    expect(note.hidden).toBe(true);
    change('bl-crop', '768');
    expect(disabled()).toEqual([]);
    change('bl-merge', 'robust');
    expect(disabled()).toEqual(['bl-crop=whole']);
    expect(note.textContent).toMatch(/Whole frame: about \d+ MB/);
    change('bl-scale', '2');
    expect(disabled()).toEqual(['bl-frames=16', 'bl-crop=whole']);
    expect(note.textContent).toMatch(/16: about \d+ MB/);
  });

  it('shows errors in the error tone and clears it again', () => {
    const { page } = connect();
    page.view.status('bad', 'error');
    expect(el('bl-status').classList.contains('bl-status-error')).toBe(true);
    page.view.status('fine', 'info');
    expect(el('bl-status').textContent).toBe('fine');
    expect(el('bl-status').classList.contains('bl-status-error')).toBe(false);
  });

  // Why this test matters: the result is the point of the page: both
  // pictures drawn at 1:1 pixels, zoomable at 1x/2x/4x, and the summary
  // lines shown.
  it('shows the result at 1:1 pixels, scales on zoom, and lists summary lines', () => {
    const drawn = stubCanvas2d();
    const { page } = connect();
    expect(el('bl-results').hidden).toBe(true);
    page.view.showResult(fakeResult());
    expect(drawn).toEqual([
      [4, 4, 9],
      [4, 4, 9],
    ]);
    expect(el('bl-results').hidden).toBe(false);
    const single = el<HTMLCanvasElement>('bl-single');
    const merged = el<HTMLCanvasElement>('bl-merged');
    expect([merged.width, merged.height]).toEqual([4, 4]);
    expect([merged.style.width, merged.style.height]).toEqual(['4px', '4px']);
    expect([single.style.width, single.style.height]).toEqual(['4px', '4px']);
    expect([...el('bl-summary').children].map((li) => li.textContent)).toEqual([
      'a line',
      'another',
    ]);

    const zoom = el<HTMLSelectElement>('bl-zoom');
    expect([...zoom.options].map((o) => o.value)).toEqual(['1', '2', '4']);
    zoom.value = '2';
    zoom.dispatchEvent(new Event('change'));
    expect([merged.style.width, merged.style.height]).toEqual(['8px', '8px']);
    expect([single.style.width, single.style.height]).toEqual(['8px', '8px']);

    zoom.value = '4';
    zoom.dispatchEvent(new Event('change'));
    expect([merged.style.width, merged.style.height]).toEqual(['16px', '16px']);
  });

  // Why this test matters: flipping between single and merged in place is
  // how a small sharpness or noise difference becomes visible on a phone.
  // Both pictures must keep the same CSS size at every zoom, so the flip
  // shows the same scene pixels under the finger.
  it('toggles between merged and single in place at the same size', () => {
    stubCanvas2d();
    const { page } = connect();
    page.view.showResult(fakeResult());

    const viewer = el('bl-viewer');
    const single = el<HTMLCanvasElement>('bl-single');
    const merged = el<HTMLCanvasElement>('bl-merged');
    const toggle = el<HTMLButtonElement>('bl-toggle-view');

    expect(merged.hidden).toBe(false);
    expect(single.hidden).toBe(true);
    expect(toggle.textContent).toContain('Merged');

    const zoom = el<HTMLSelectElement>('bl-zoom');
    zoom.value = '4';
    zoom.dispatchEvent(new Event('change'));
    toggle.click();
    expect(merged.hidden).toBe(true);
    expect(single.hidden).toBe(false);
    expect(toggle.textContent).toContain('Single');
    expect(viewer.contains(single)).toBe(true);
    expect([single.style.width, single.style.height]).toEqual([
      merged.style.width,
      merged.style.height,
    ]);
    expect(single.style.width).toBe('16px');

    toggle.click();
    expect(merged.hidden).toBe(false);
    expect(single.hidden).toBe(true);
  });

  // Why this test matters: Save burst must be enabled only after a result
  // exists, wire to controls.save, and lock while saving.
  it('wires Save burst after a result and disables it while saving', () => {
    stubCanvas2d();
    const { page, calls } = connect();
    const save = el<HTMLButtonElement>('bl-save');
    expect(save.disabled).toBe(true);

    page.view.showResult(fakeResult());
    expect(save.disabled).toBe(false);
    save.click();
    expect(calls).toEqual(['save']);

    page.view.setSaving(true);
    expect(save.disabled).toBe(true);
    expect(save.textContent).toBe('Saving...');

    page.view.setSaving(false);
    expect(save.disabled).toBe(false);
    expect(save.textContent).toBe('Save burst');
  });

  // Why this test matters: a save holds the burst it packs, and a new
  // burst next to it would be over the memory budget. Capture is off while
  // a save runs, also when AR starts during the save, and comes back when
  // the save ends, however it ended: a button that is offered and then
  // refuses tells the tester nothing.
  it('disables Capture burst while a save runs', () => {
    stubCanvas2d();
    const { page } = connect();
    const capture = el<HTMLButtonElement>('bl-capture');
    page.view.showResult(fakeResult());
    page.view.setState('running');
    expect(capture.disabled).toBe(false);

    page.view.setSaving(true);
    expect(capture.disabled).toBe(true);
    page.view.setState('idle');
    page.view.setState('running');
    expect(capture.disabled).toBe(true);

    page.view.setSaving(false);
    expect(capture.disabled).toBe(false);
    page.view.setState('idle');
    expect(capture.disabled).toBe(true);
  });

  // Why this test matters: encoding a burst while the camera is read back
  // or the merge runs would stall both; Save stays locked in those states.
  it('locks Save burst while capturing and merging', () => {
    stubCanvas2d();
    const { page } = connect();
    page.view.showResult(fakeResult());
    const save = el<HTMLButtonElement>('bl-save');
    const look = (state: Parameters<typeof page.view.setState>[0]) => {
      page.view.setState(state);
      return save.disabled;
    };
    expect(look('running')).toBe(false);
    expect(look('capturing')).toBe(true);
    expect(look('merging')).toBe(true);
    expect(look('idle')).toBe(false);
  });

  // Why this test matters: a new capture drops the last burst, so two
  // whole-frame bursts are never held at once. Save must then stay off
  // until the new burst has a result, or it would do nothing.
  it('keeps Save off after the burst is dropped until the next result', () => {
    stubCanvas2d();
    const { page } = connect();
    page.view.showResult(fakeResult());
    const save = el<HTMLButtonElement>('bl-save');
    page.view.dropBurst();
    page.view.setState('idle');
    expect(save.disabled).toBe(true);
    page.view.showResult(fakeResult());
    expect(save.disabled).toBe(false);
  });

  // Why this test matters: a browser that gives no 2D canvas context
  // cannot draw the pictures. Swallowing that showed "Done" over two blank
  // canvases; the view must throw, so the session shows the failure, and
  // keep the results block hidden.
  it('refuses to show a result it cannot draw', () => {
    const { page } = connect();
    expect(() => page.view.showResult(fakeResult(['x']))).toThrow(
      /2D canvas context/
    );
    expect(el('bl-results').hidden).toBe(true);
  });
});
