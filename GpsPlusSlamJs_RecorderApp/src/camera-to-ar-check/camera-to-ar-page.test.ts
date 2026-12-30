// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { CAMERA_MESSAGES, createCheckPage } from './camera-to-ar-page';
import { checkActions, createCheckStore } from './camera-to-ar-slice';
import { entryTexts, reportText, requestedWay } from './camera-to-ar-view';

/** Wired against the real markup: the element ids are the contract. */
const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const read = (file: string) => readFileSync(resolve(appRoot, file), 'utf8');

beforeEach(() => {
  const body =
    /<body[^>]*>([\s\S]*)<\/body>/i.exec(
      read('camera-to-ar-check.html')
    )?.[1] ?? '';
  document.body.innerHTML = body.replace(/<script[\s\S]*?<\/script>/gi, '');
});

function setup() {
  const store = createCheckStore('stop-first');
  const page = createCheckPage(document);
  const render = () => page.render(store.getState());
  store.subscribe(render);
  render();
  return store;
}
const shown = (id: string) =>
  document.getElementById(id)?.closest('[hidden]') === null;
const buttons = () => ['ca-start', 'ca-retry', 'ca-end', 'ca-no'].filter(shown);

describe('camera to AR page', () => {
  // Why this matters: the still picture must cover exactly the time from the
  // tap to the first drawn pose. Gone earlier, the person sees black that is
  // the page's fault; kept longer, it hides AR. One main action per screen.
  it('shows the still picture until the first pose, and one action per step', () => {
    const { dispatch } = setup();
    dispatch(checkActions.cameraLive());
    expect([shown('ca-video'), shown('ca-still')]).toEqual([true, false]);
    expect(buttons()).toEqual(['ca-start']);
    dispatch(checkActions.tryStarted());
    expect([shown('ca-video'), shown('ca-still')]).toEqual([false, true]);
    expect(buttons()).toEqual([]);
    dispatch(checkActions.sessionArrived({ sessionMs: 300, features: null }));
    dispatch(checkActions.firstFrame(400));
    expect(shown('ca-still')).toBe(true);
    dispatch(checkActions.firstPose(500));
    expect(shown('ca-still')).toBe(false);
    expect(document.getElementById('ca-times')?.textContent).toContain(
      'Tap to first pose: 0.50 s'
    );
    expect(buttons()).toEqual(['ca-end']);
    dispatch(checkActions.tryEnded());
    expect(buttons()).toEqual(['ca-no']);
    dispatch(checkActions.answered(true));
    expect(buttons()).toEqual(['ca-start']);
    expect(document.getElementById('ca-list')?.textContent).toContain(
      'Black in between: yes'
    );
  });

  // Why this matters: after a refusal the browser does not ask again, so the
  // page is the only place that says how to go on.
  it('says how to allow a refused camera again', () => {
    const { dispatch } = setup();
    dispatch(
      checkActions.cameraFailed({ refused: true, error: 'NotAllowedError' })
    );
    expect(document.getElementById('ca-message')?.textContent).toBe(
      CAMERA_MESSAGES.refused
    );
    expect(buttons()).toEqual(['ca-retry']);
  });
});

describe('camera to AR words', () => {
  // Why this matters: the way decides what is measured, and a plain address must
  // run the documented default.
  it('reads the way from the address', () => {
    expect(requestedWay('?way=stop-after')).toBe('stop-after');
    expect(requestedWay('?way=stop-first')).toBe('stop-first');
    expect(requestedWay('?way=other')).toBe('stop-first');
    expect(requestedWay('')).toBe('stop-first');
  });

  // Why this matters: the copied text is all that leaves the phone; a time
  // that was never reached must not read as a fast one.
  it('names the way, unreached times, errors and the granted features', () => {
    const store = setup();
    store.dispatch(checkActions.tryStarted());
    store.dispatch(
      checkActions.sessionArrived({ sessionMs: 1234, features: ['a', 'b'] })
    );
    store.dispatch(checkActions.tryFailed('SecurityError: gl'));
    expect(entryTexts(store.getState().entries)).toEqual([
      'Try 1, camera stopped first\nTap to session: 1.23 s\nTap to first frame: not reached\nTap to first pose: not reached\nError: SecurityError: gl',
    ]);
    const text = reportText(store.getState(), { browser: 'B', build: 'C' });
    expect(text).toContain('Browser: B');
    expect(text).toContain('Granted: a, b');
  });
});

describe('camera to AR page in the build', () => {
  // Why this matters: only a build entry exists on a deployed preview, the
  // one place the page is used, and no other page may lead to it.
  it('is a build entry and linked from no other page', () => {
    expect(read('config/vite.config.ts')).toContain(
      "'../camera-to-ar-check.html'"
    );
    expect(read('index.html')).not.toContain('camera-to-ar-check');
  });
});
