import { describe, expect, it } from 'vitest';
import type { LabGrab, LabMergeResult } from './burst-lab-burst';
import type { LabSettings, LabState, BurstLabView } from './burst-lab-page';
import {
  createBurstLab,
  type LabScene,
  type XrSessionLike,
  type XrSystemLike,
} from './burst-lab-session';

/** A 16 x 16 textured grab, still pose. */
function grab(timeMs: number): LabGrab {
  const size = 16;
  const data = new Uint8ClampedArray(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const v = 128 + 60 * Math.sin(i * 0.7) * Math.cos(i * 0.13);
    data.set([v, v, v, 255], i * 4);
  }
  return {
    rgba: { data, width: size, height: size },
    pose: { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
    intrinsics: { fx: 100, fy: 100, cx: 8, cy: 8 },
    timeMs,
    readbackMs: 2,
  };
}

function harness(
  options: {
    xr?: 'none' | 'unsupported' | 'rejects' | 'not-supported';
    /** scene.start() rejects after the session was granted. */
    sceneRejects?: boolean;
    /** session.end() rejects without firing 'end'. */
    endRejects?: boolean;
    settings?: LabSettings;
  } = {}
) {
  const states: LabState[] = [];
  const statuses: Array<[string, 'info' | 'error']> = [];
  const results: LabMergeResult[] = [];
  const view: BurstLabView = {
    status: (text, tone) => statuses.push([text, tone]),
    setState: (s) => states.push(s),
    showResult: (r) => results.push(r),
  };
  const endListeners: Array<() => void> = [];
  let ended = 0;
  const session: XrSessionLike = {
    end: () => {
      ended++;
      if (options.endRejects) {
        return Promise.reject(new Error('session already gone'));
      }
      for (const l of endListeners) l();
      return Promise.resolve();
    },
    addEventListener: (_type, listener) => endListeners.push(listener),
  };
  const requests: unknown[] = [];
  const xr: XrSystemLike = {
    isSessionSupported: () => Promise.resolve(options.xr !== 'unsupported'),
    requestSession: (mode, init) => {
      requests.push([mode, init]);
      if (options.xr === 'not-supported') {
        const error = new Error('features not supported');
        error.name = 'NotSupportedError';
        return Promise.reject(error);
      }
      return options.xr === 'rejects'
        ? Promise.reject(new Error('camera-access denied'))
        : Promise.resolve(session);
    },
  };
  let onFrame: ((grab: () => LabGrab | null) => void) | null = null;
  const scene: LabScene = {
    start: (_s, cb) => {
      onFrame = cb;
      return options.sceneRejects
        ? Promise.reject(new Error('no WebGL context'))
        : Promise.resolve();
    },
  };
  const deferred: Array<() => void> = [];
  const overlayRoot = { id: 'root' } as unknown as Element;
  const lab = createBurstLab({
    xr: options.xr === 'none' ? undefined : xr,
    overlayRoot,
    scene,
    view,
    settings: () => options.settings ?? { frames: 4, cropSize: 16, scale: 1 },
    defer: (fn) => deferred.push(fn),
  });
  let grabs = 0;
  const frame = (g: LabGrab | null = grab(grabs * 33)) =>
    onFrame?.(() => {
      grabs++;
      return g;
    });
  return {
    lab,
    states,
    statuses,
    results,
    requests,
    overlayRoot,
    frame,
    grabs: () => grabs,
    ended: () => ended,
    runDeferred: () => deferred.splice(0).forEach((fn) => fn()),
  };
}

describe('the burst lab session', () => {
  // Why this test matters: on a browser without WebXR AR the page must say
  // so instead of offering a button that cannot work.
  it('reports AR as unavailable without WebXR or without immersive-ar', async () => {
    for (const xr of ['none', 'unsupported'] as const) {
      const h = harness({ xr });
      expect(await h.lab.checkSupport()).toBe(false);
      expect(h.states.at(-1)).toBe('unavailable');
      expect(h.statuses.at(-1)?.[1]).toBe('error');
    }
  });

  // Why this test matters: the raw camera image needs camera-access, and
  // the Capture button lives in the panel, which only the dom overlay
  // keeps on screen over the camera. A session without it could not take
  // a burst, so both are required.
  it('requires camera-access and the panel as dom overlay', async () => {
    const h = harness();
    await h.lab.checkSupport();
    await h.lab.toggle();
    expect(h.requests).toEqual([
      [
        'immersive-ar',
        {
          requiredFeatures: ['camera-access', 'dom-overlay'],
          domOverlay: { root: h.overlayRoot },
        },
      ],
    ]);
    expect(h.states).toEqual(['idle', 'starting', 'running']);
  });

  // Why this test matters: a session granted before the scene failed
  // would stay open behind an idle page, and the next Start AR press would
  // only end it. The page must end it and show why the start failed.
  it('ends the granted session when the scene fails to start', async () => {
    const h = harness({ sceneRejects: true });
    await h.lab.checkSupport();
    await h.lab.toggle();
    expect(h.ended()).toBe(1);
    expect(h.states.at(-1)).toBe('idle');
    expect(h.statuses.at(-1)).toEqual([
      'Could not start AR: no WebGL context',
      'error',
    ]);
    await h.lab.toggle();
    expect(h.requests).toHaveLength(2);
  });

  // Why this test matters: the async-UI rule: a failed start is shown and
  // the button returns to its start state.
  it('shows a failed start and returns to idle', async () => {
    const h = harness({ xr: 'rejects' });
    await h.lab.toggle();
    expect(h.states.at(-1)).toBe('idle');
    expect(h.statuses.at(-1)).toEqual([
      'Could not start AR: camera-access denied',
      'error',
    ]);
  });

  // Why this test matters: with dom-overlay required, a browser that has
  // camera access but no overlay refuses the session as NotSupportedError.
  // The raw browser text does not say which feature is missing; the page
  // must say that it needs both.
  it('says both features are needed when the browser cannot give them', async () => {
    const h = harness({ xr: 'not-supported' });
    await h.lab.toggle();
    expect(h.states.at(-1)).toBe('idle');
    expect(h.statuses.at(-1)).toEqual([
      'Could not start AR: this browser cannot give camera access together with the panel overlay, and the lab needs both.',
      'error',
    ]);
  });

  // Why this test matters: the whole lab in one pass. No readback before
  // the capture (it costs frame time), exactly the burst size read after
  // it, then the session ends, the merge runs once the page has shown the
  // merging state, and the result is shown.
  it('captures the burst, ends AR, merges and shows the result', async () => {
    const h = harness();
    await h.lab.toggle();
    h.frame();
    expect(h.grabs()).toBe(0);
    h.lab.capture();
    for (let i = 0; i < 6; i++) h.frame();
    expect(h.grabs()).toBe(4);
    expect(h.ended()).toBe(1);
    expect(h.states.at(-1)).toBe('merging');
    expect(h.results).toHaveLength(0);
    h.runDeferred();
    expect(h.results).toHaveLength(1);
    expect(h.results[0]!.lines.join(' ')).toContain('4 frames');
    expect(h.states.at(-1)).toBe('idle');
  });

  // Why this test matters: without a camera image (camera-access not
  // really granted) the capture must not wait forever.
  it('gives up when no camera image arrives', async () => {
    const h = harness();
    await h.lab.toggle();
    h.lab.capture();
    for (let i = 0; i < 61; i++) h.frame(null);
    expect(h.ended()).toBe(1);
    expect(h.statuses.at(-1)?.[1]).toBe('error');
    expect(h.states.at(-1)).toBe('idle');
  });

  // Why this test matters: AR can end mid-burst (the user, the system);
  // the page must say the burst was not completed and not merge part of it.
  it('reports a session that ends before the burst is full', async () => {
    const h = harness();
    await h.lab.toggle();
    h.lab.capture();
    h.frame();
    await h.lab.toggle();
    h.runDeferred();
    expect(h.results).toHaveLength(0);
    expect(h.statuses.at(-1)?.[0]).toMatch(/ended before the burst/);
    expect(h.states.at(-1)).toBe('idle');
  });

  // Why this test matters: the async-UI rule. A session.end() that rejects
  // fires no 'end' event, so without a catch the page would stay in
  // running (or capturing) with a dead session, and Start AR would try to
  // end it again forever. The error must be shown and the page reset.
  it('shows a rejecting session end and returns to idle', async () => {
    const h = harness({ endRejects: true });
    await h.lab.toggle();
    await h.lab.toggle();
    expect(h.states.at(-1)).toBe('idle');
    expect(h.statuses.at(-1)).toEqual([
      'AR may already have ended: session already gone',
      'error',
    ]);
    await h.lab.toggle();
    expect(h.states.at(-1)).toBe('running');

    const g = harness({ endRejects: true });
    await g.lab.toggle();
    g.lab.capture();
    for (let i = 0; i < 61; i++) g.frame(null);
    await Promise.resolve();
    await Promise.resolve();
    expect(g.states.at(-1)).toBe('idle');
    expect(g.statuses.at(-1)?.[0]).toMatch(/was camera access granted/);
    await g.lab.toggle();
    expect(g.states.at(-1)).toBe('running');
  });

  // Why this test matters: the burst is full and the merge is deferred
  // when AR is ended; a rejecting end() must not throw the captured frames
  // away before the merge runs.
  it('still merges a full burst when ending AR fails', async () => {
    const h = harness({ endRejects: true });
    await h.lab.toggle();
    h.lab.capture();
    for (let i = 0; i < 4; i++) h.frame();
    await Promise.resolve();
    await Promise.resolve();
    h.runDeferred();
    expect(h.results).toHaveLength(1);
    expect(h.states.at(-1)).toBe('idle');
    await h.lab.toggle();
    expect(h.states.at(-1)).toBe('running');
  });
});
