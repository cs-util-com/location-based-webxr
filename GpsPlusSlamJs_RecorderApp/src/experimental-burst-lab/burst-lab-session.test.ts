import { describe, expect, it, vi } from 'vitest';
import type { ShareOrDownloadResult } from 'gps-plus-slam-app-framework/storage';
import {
  BlobReader,
  TextWriter,
  Uint8ArrayWriter,
  ZipReader,
} from '@zip.js/zip.js';
import { imageInfo } from 'gps-plus-slam-app-framework/utils/image-header';
import { buildBurstExportZip, type BurstExportJson } from './burst-lab-export';
import type * as BurstLabExport from './burst-lab-export';
import type { LabGrab, LabMergeResult } from './burst-lab-burst';
import type { LabSettings, LabState, BurstLabView } from './burst-lab-page';
import {
  createBurstLab,
  type LabScene,
  type XrSessionLike,
  type XrSystemLike,
} from './burst-lab-session';

// A pass-through spy, so a test can see when the zip build starts.
vi.mock('./burst-lab-export', async (importOriginal) => {
  const actual = await importOriginal<typeof BurstLabExport>();
  return { ...actual, buildBurstExportZip: vi.fn(actual.buildBurstExportZip) };
});

/** A textured grab (16 x 16 unless sized), still pose, slightly varied per index so consecutive grabs are not duplicates. */
function grab(
  timeMs: number,
  variant = Math.round(timeMs),
  width = 16,
  height = width
): LabGrab {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const v = 128 + 60 * Math.sin(i * 0.7 + variant * 0.1) * Math.cos(i * 0.13);
    data.set([v, v, v, 255], i * 4);
  }
  return {
    rgba: { data, width, height },
    pose: { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
    intrinsics: { fx: 100, fy: 100, cx: width / 2, cy: height / 2 },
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
    /** session.end() settles only when the test calls `finishEnd()`. */
    endPending?: boolean;
    settings?: LabSettings;
    exportOutcome?: ShareOrDownloadResult | Error;
  } = {}
) {
  const states: LabState[] = [];
  const statuses: Array<[string, 'info' | 'error']> = [];
  const results: LabMergeResult[] = [];
  const savingStates: boolean[] = [];
  let drops = 0;
  const exported: Array<{ blob: Blob; filename: string }> = [];
  let showError: Error | null = null;
  const view: BurstLabView = {
    status: (text, tone) => statuses.push([text, tone]),
    setState: (s) => states.push(s),
    showResult: (r) => {
      if (showError) throw showError;
      results.push(r);
    },
    setSaving: (s) => savingStates.push(s),
    dropBurst: () => {
      drops++;
    },
  };
  const endListeners: Array<() => void> = [];
  let ended = 0;
  let finishEnd = () => undefined as void;
  const session: XrSessionLike = {
    end: () => {
      ended++;
      if (options.endRejects) {
        return Promise.reject(new Error('session already gone'));
      }
      const done = () => {
        for (const l of endListeners) l();
      };
      if (options.endPending) {
        return new Promise<void>((resolve) => {
          finishEnd = () => {
            done();
            resolve();
          };
        });
      }
      done();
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
  let onFrame: ((grab: () => LabGrab | null, timeMs: number) => void) | null =
    null;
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
    settings: () =>
      options.settings ?? {
        frames: 4,
        cropSize: 16,
        scale: 1,
        spacingMs: 0,
        merge: 'robust',
      },
    defer: (fn) => deferred.push(fn),
    exportZip: (blob, filename) => {
      exported.push({ blob, filename });
      if (options.exportOutcome instanceof Error) {
        return Promise.reject(options.exportOutcome);
      }
      return Promise.resolve(
        options.exportOutcome ?? { route: 'download', delivered: true }
      );
    },
  });
  let grabs = 0;
  let tick = 0;
  const frame = (
    g: LabGrab | null = grab(tick * 33, tick),
    timeMs: number = g?.timeMs ?? tick * 33
  ) => {
    tick++;
    onFrame?.(() => {
      grabs++;
      return g;
    }, timeMs);
  };
  return {
    lab,
    states,
    statuses,
    results,
    savingStates,
    exported,
    drops: () => drops,
    requests,
    overlayRoot,
    frame,
    grabs: () => grabs,
    ended: () => ended,
    finishEnd: () => finishEnd(),
    /** Fire the session's 'end' event while end() itself stays pending. */
    fireEndEvent: () => endListeners.forEach((l) => l()),
    runDeferred: () => deferred.splice(0).forEach((fn) => fn()),
    /** Make the view's showResult throw, as the page does without a 2D context. */
    failShowResult: (error: Error) => {
      showError = error;
    },
  };
}

/** Let pending promise callbacks run. */
async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve();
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
    expect(h.statuses.at(-1)).toEqual([
      'Aim at fine detail, hold steady, then press Capture burst.',
      'info',
    ]);
    h.lab.capture();
    for (let i = 0; i < 6; i++) h.frame();
    expect(h.grabs()).toBe(4);
    expect(h.ended()).toBe(1);
    expect(h.states.at(-1)).toBe('merging');
    expect(h.results).toHaveLength(0);
    await flush();
    h.runDeferred();
    expect(h.results).toHaveLength(1);
    expect(h.results[0]!.lines.join(' ')).toContain('4 frames');
    expect(h.results[0]!.method).toBe('robust');
    expect(h.states.at(-1)).toBe('idle');
  });

  // Why this test matters: the merge holds the main thread for seconds.
  // Started before the session has ended, it would hold the immersive
  // session's teardown behind it and leave the phone frozen in AR; the
  // merge must wait until the session has ended.
  it('starts the merge only after the session has ended', async () => {
    const h = harness({ endPending: true });
    await h.lab.toggle();
    h.lab.capture();
    for (let i = 0; i < 4; i++) h.frame();
    expect(h.ended()).toBe(1);
    expect(h.states.at(-1)).toBe('merging');
    await flush();
    h.runDeferred();
    expect(h.results).toHaveLength(0);
    h.finishEnd();
    await flush();
    h.runDeferred();
    expect(h.results).toHaveLength(1);
    expect(h.states.at(-1)).toBe('idle');
  });

  // Why this test matters: end() is the browser's promise; one that never
  // settles must not lose the burst. The session's 'end' event says the
  // same thing, so whichever comes first starts the merge, and only once.
  it("starts the merge on the session's 'end' event when end() stays pending", async () => {
    const h = harness({ endPending: true });
    await h.lab.toggle();
    h.lab.capture();
    for (let i = 0; i < 4; i++) h.frame();
    h.fireEndEvent();
    await flush();
    h.runDeferred();
    expect(h.results).toHaveLength(1);
    h.finishEnd();
    await flush();
    h.runDeferred();
    expect(h.results).toHaveLength(1);
    expect(h.states.at(-1)).toBe('idle');
  });

  // Why this test matters: the method picked on the page is the one that
  // runs; a selector the session ignored would compare a merge with itself.
  // Both methods are picked in turn: a session that dropped the pick falls
  // back to the runner's denoise and fails the robust pick, and one that
  // hard-coded either method fails the other pick.
  it('runs the method picked in the settings', async () => {
    for (const merge of ['robust', 'denoise'] as const) {
      const h = harness({
        settings: {
          frames: 4,
          cropSize: 16,
          scale: 1,
          spacingMs: 0,
          merge,
        },
      });
      await h.lab.toggle();
      h.lab.capture();
      for (let i = 0; i < 6; i++) h.frame();
      await flush();
      h.runDeferred();
      expect(h.results[0]!.method).toBe(merge);
    }
  });

  /** The status a capture gives up with when no camera image arrives. */
  const NO_IMAGE =
    'No camera image with a pose for about 3 s: AR lost tracking, or camera access was not granted. AR ended.';

  /** Feed frames without a grab every 16 ms (a 60 Hz XR loop) after `fromMs`, up to and including `toMs`. */
  const missingUntil = (
    h: ReturnType<typeof harness>,
    fromMs: number,
    toMs: number
  ) => {
    for (let t = fromMs + 16; t <= toMs; t += 16) h.frame(null, t);
  };

  // Why this test matters: without a camera image (camera access not
  // really granted, or tracking lost so the frame has no viewer pose) the
  // capture must not wait forever, as Stop AR is disabled while capturing.
  // The bound is time since the burst's first attempt, 3 s plus the
  // spacing, and its exact edge is pinned: at the bound it keeps waiting,
  // 1 ms past it it gives up with a message naming both causes.
  it.each([0, 100])(
    'gives up when no camera image arrives for longer than the bound (spacing %i ms)',
    async (spacingMs) => {
      const h = harness({
        settings: {
          frames: 4,
          cropSize: 16,
          scale: 1,
          spacingMs,
          merge: 'robust',
        },
      });
      await h.lab.toggle();
      h.lab.capture();
      h.frame(null, 0);
      missingUntil(h, 0, 3000 + spacingMs);
      h.frame(null, 3000 + spacingMs);
      expect(h.ended()).toBe(0);
      expect(h.states.at(-1)).toBe('capturing');
      h.frame(null, 3001 + spacingMs);
      expect(h.ended()).toBe(1);
      expect(h.states.at(-1)).toBe('idle');
      expect(h.statuses.at(-1)).toEqual([NO_IMAGE, 'error']);
    }
  );

  // Why this test matters: a frame has no camera image while AR has lost
  // tracking (no viewer pose), which often lasts a second or two. A bound
  // in frames ends the burst after 1 s at 60 Hz; a pause of missing grabs
  // shorter than the bound must leave the capture running, and the burst
  // must still fill and merge once images come back.
  it.each([0, 100])(
    'keeps capturing through a pause of missing images shorter than the bound (spacing %i ms)',
    async (spacingMs) => {
      const h = harness({
        settings: {
          frames: 3,
          cropSize: 16,
          scale: 1,
          spacingMs,
          merge: 'robust',
        },
      });
      await h.lab.toggle();
      h.lab.capture();
      h.frame(grab(0, 1), 0);
      missingUntil(h, 0, 3000 + spacingMs);
      expect(h.ended()).toBe(0);
      expect(h.states.at(-1)).toBe('capturing');
      h.frame(grab(3100 + spacingMs, 2), 3100 + spacingMs);
      h.frame(grab(3300 + 2 * spacingMs, 3), 3300 + 2 * spacingMs);
      expect(h.ended()).toBe(1);
      await flush();
      h.runDeferred();
      expect(h.results).toHaveLength(1);
    }
  );

  // Why this test matters: a repeated camera image is still an image, so
  // it restarts the missing-image bound. Frames without an image mixed
  // with repeats (a camera and a tracker both stalling) must not add up to
  // a give-up while no gap without an image reaches the bound; the repeats
  // keep their own bound from the last kept frame.
  it('does not add up missing images separated by repeated images', async () => {
    const h = harness({
      settings: {
        frames: 3,
        cropSize: 16,
        scale: 1,
        spacingMs: 0,
        merge: 'robust',
      },
    });
    await h.lab.toggle();
    h.lab.capture();
    const first = grab(0, 1);
    h.frame(first, 0);
    for (let t = 16; t <= 2900; t += 32) {
      h.frame({ ...first, timeMs: t }, t);
      h.frame(null, t + 16);
    }
    expect(h.ended()).toBe(0);
    expect(h.states.at(-1)).toBe('capturing');
    h.frame(grab(2950, 2), 2950);
    h.frame(grab(3000, 3), 3000);
    expect(h.ended()).toBe(1);
    await flush();
    h.runDeferred();
    expect(h.results).toHaveLength(1);
  });

  // Why this test matters: the view throws when it cannot draw the result
  // (no 2D canvas context); the page must show that failure and return to
  // idle, never "Done" over blank canvases.
  it('shows a result the view cannot draw as a failure', async () => {
    const h = harness();
    h.failShowResult(new Error('no 2D canvas context'));
    await h.lab.toggle();
    h.lab.capture();
    for (let i = 0; i < 4; i++) h.frame();
    await flush();
    h.runDeferred();
    expect(h.statuses.at(-1)).toEqual([
      'The merge failed: no 2D canvas context',
      'error',
    ]);
    expect(h.statuses.some(([text]) => text.startsWith('Done'))).toBe(false);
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
    g.frame(null, 0);
    g.frame(null, 3001);
    await Promise.resolve();
    await Promise.resolve();
    expect(g.states.at(-1)).toBe('idle');
    expect(g.statuses.at(-1)?.[0]).toBe(NO_IMAGE);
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
    await flush();
    h.runDeferred();
    expect(h.results).toHaveLength(1);
    expect(h.states.at(-1)).toBe('idle');
    await h.lab.toggle();
    expect(h.states.at(-1)).toBe('running');
  });
});

interface FakeSession extends XrSessionLike {
  /** Fire the session's 'end' event, as the browser does after the session is gone. */
  fireEnd(): void;
  readonly endCalls: () => number;
}

/**
 * A fake closer to the browser than `harness`: one session per request,
 * an 'end' event that fires only when the test says so (never inside
 * `end()`), and scene starts the test resolves or rejects one by one. It
 * can express a late event of an older session after a newer start.
 */
function liveHarness() {
  const states: LabState[] = [];
  const statuses: Array<[string, 'info' | 'error']> = [];
  const view: BurstLabView = {
    status: (text, tone) => statuses.push([text, tone]),
    setState: (s) => states.push(s),
    showResult: () => undefined,
    setSaving: () => undefined,
    dropBurst: () => undefined,
  };
  const sessions: FakeSession[] = [];
  const xr: XrSystemLike = {
    isSessionSupported: () => Promise.resolve(true),
    requestSession: () => {
      const listeners: Array<() => void> = [];
      let endCalls = 0;
      const session: FakeSession = {
        end: () => {
          endCalls++;
          return Promise.resolve();
        },
        addEventListener: (_type, listener) => listeners.push(listener),
        fireEnd: () => listeners.forEach((l) => l()),
        endCalls: () => endCalls,
      };
      sessions.push(session);
      return Promise.resolve(session);
    },
  };
  const starts: Array<{ resolve(): void; reject(error: unknown): void }> = [];
  const scene: LabScene = {
    start: () =>
      new Promise<void>((resolve, reject) => starts.push({ resolve, reject })),
  };
  const lab = createBurstLab({
    xr,
    overlayRoot: {} as Element,
    scene,
    view,
    settings: () => ({
      frames: 4,
      cropSize: 16,
      scale: 1,
      spacingMs: 0,
      merge: 'robust',
    }),
    defer: () => undefined,
  });
  return { lab, states, statuses, sessions, starts };
}

/** Let every pending promise callback run. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('the burst lab session against late browser events', () => {
  // Why this test matters: the system can end AR while the renderer is
  // still starting. The page then returns to idle; the scene start that
  // resolves afterwards must not set running with no session, where
  // Capture would wait in capturing for frames that never come.
  it('stays idle when AR ends before the scene start resolves', async () => {
    const h = liveHarness();
    const starting = h.lab.toggle();
    await settle();
    h.sessions[0]!.fireEnd();
    h.starts[0]!.resolve();
    await starting;
    expect(h.states.at(-1)).toBe('idle');
    h.lab.capture();
    expect(h.states.at(-1)).toBe('idle');
  });

  // Why this test matters: session A ends while its scene is starting,
  // the user starts B, and only then A's scene start fails. That late
  // failure belongs to A: it must neither end B nor reset the page.
  it('keeps a newer session when an older scene start fails late', async () => {
    const h = liveHarness();
    const first = h.lab.toggle();
    await settle();
    h.sessions[0]!.fireEnd();
    const second = h.lab.toggle();
    await settle();
    h.starts[1]!.resolve();
    await second;
    expect(h.states.at(-1)).toBe('running');
    h.starts[0]!.reject(new Error('no WebGL context'));
    await first;
    await settle();
    expect(h.states.at(-1)).toBe('running');
    expect(h.sessions[1]!.endCalls()).toBe(0);
    await h.lab.toggle();
    expect(h.sessions[1]!.endCalls()).toBe(1);
  });

  // Why this test matters: only a refused session request means the
  // browser cannot give camera access with the overlay. A renderer that
  // fails with NotSupportedError has its own reason, and the operator
  // needs the browser's text, not the missing-features message.
  it("keeps the browser's text when the scene start fails with NotSupportedError", async () => {
    const h = liveHarness();
    const starting = h.lab.toggle();
    await settle();
    const error = new Error('the WebGL context is not XR compatible');
    error.name = 'NotSupportedError';
    h.starts[0]!.reject(error);
    await starting;
    expect(h.statuses.at(-1)).toEqual([
      'Could not start AR: the WebGL context is not XR compatible',
      'error',
    ]);
    expect(h.states.at(-1)).toBe('idle');
  });

  // Why this test matters: a session dropped after a failed start is
  // ended, and the browser fires its 'end' event later, possibly after
  // the user has started a new session. That late event must not reset
  // the new session's page.
  it('ignores the late end event of a session dropped after a failed start', async () => {
    const h = liveHarness();
    const first = h.lab.toggle();
    await settle();
    h.starts[0]!.reject(new Error('no WebGL context'));
    await first;
    expect(h.states.at(-1)).toBe('idle');
    expect(h.sessions[0]!.endCalls()).toBe(1);
    const second = h.lab.toggle();
    await settle();
    h.starts[1]!.resolve();
    await second;
    h.sessions[0]!.fireEnd();
    expect(h.states.at(-1)).toBe('running');
    h.lab.capture();
    expect(h.states.at(-1)).toBe('capturing');
  });
});

describe('the burst lab session and the memory budget', () => {
  // Why this test matters: the page disables over-budget options, but a
  // browser can restore a form state the page never offered. A capture
  // over the budget must be refused before any frame is read back, and AR
  // keeps running so the operator can pick smaller settings.
  it('refuses to capture a burst over the memory budget', async () => {
    const h = harness({
      settings: {
        frames: 16,
        cropSize: 768,
        scale: 2,
        spacingMs: 100,
        merge: 'robust',
      },
    });
    await h.lab.toggle();
    h.lab.capture();
    for (let i = 0; i < 3; i++) h.frame();
    expect(h.grabs()).toBe(0);
    expect(h.states.at(-1)).toBe('running');
    const [text, tone] = h.statuses.at(-1)!;
    expect(tone).toBe('error');
    expect(text).toMatch(/memory budget/);
  });

  // Why this test matters: the page checks whole frames at the nominal
  // 886 x 1920 px before AR starts. A camera image larger than that is
  // known only from the first frame, and a burst of it over the budget
  // must stop there, before more frames are held, naming the real size.
  it('refuses a whole-frame burst whose real frame size is over the budget', async () => {
    const h = harness({
      settings: {
        frames: 16,
        cropSize: 'whole',
        scale: 1,
        spacingMs: 0,
        merge: 'denoise',
      },
    });
    await h.lab.toggle();
    h.lab.capture();
    expect(h.states.at(-1)).toBe('capturing');
    h.frame(grab(0, 0, 1080, 2400), 0);
    expect(h.grabs()).toBe(1);
    h.frame(grab(33, 1, 1080, 2400), 33);
    expect(h.grabs()).toBe(1);
    expect(h.states.at(-1)).toBe('running');
    expect(h.results).toHaveLength(0);
    const [text, tone] = h.statuses.at(-1)!;
    expect(tone).toBe('error');
    expect(text).toMatch(/1080 x 2400 px/);
    expect(text).toMatch(/memory budget/);
    // At this size even 8 frames are over the budget (the burst itself
    // grows with the frame count), so only a square crop helps.
    expect(text).toMatch(/Pick a square crop\.$/);
    expect(text).not.toMatch(/fewer frames|8 frames/);
  });

  // Why this test matters: a camera image a little over the nominal size
  // can be over the budget at 16 frames yet fit at 8, and the advice must
  // name the fewer frames that would let the burst run.
  it('advises 8 frames when a whole-frame burst fits with fewer frames', async () => {
    const h = harness({
      settings: {
        frames: 16,
        cropSize: 'whole',
        scale: 1,
        spacingMs: 0,
        merge: 'denoise',
      },
    });
    await h.lab.toggle();
    h.lab.capture();
    h.frame(grab(0, 0, 1080, 2000), 0);
    expect(h.states.at(-1)).toBe('running');
    const [text, tone] = h.statuses.at(-1)!;
    expect(tone).toBe('error');
    expect(text).toMatch(/1080 x 2000 px/);
    expect(text).toMatch(/Pick 8 frames or a square crop\.$/);
  });
});

describe('the burst lab session spacing, duplicates and export', () => {
  // Why this test matters: reading back the camera on every XR frame while
  // waiting for the spacing interval wastes GPU time; the session must skip
  // calling grab() until the interval has elapsed.
  it('skips GPU readbacks during the spacing interval and skips duplicates', async () => {
    const h = harness({
      settings: {
        frames: 3,
        cropSize: 16,
        scale: 1,
        spacingMs: 100,
        merge: 'robust',
      },
    });
    await h.lab.toggle();
    h.lab.capture();

    const f0 = grab(0, 1);
    h.frame(f0, 0); // kept (1/3)
    h.frame(grab(33, 2), 33); // skipped by spacing (no grab)
    h.frame(grab(66, 3), 66); // skipped by spacing (no grab)
    h.frame({ ...f0, timeMs: 100 }, 100); // grabbed, skipped as duplicate
    h.frame(grab(116, 4), 116); // kept (2/3)
    h.frame(grab(150, 5), 150); // skipped by spacing (no grab)
    h.frame(grab(216, 6), 216); // kept (3/3) -> full

    expect(h.grabs()).toBe(4); // 3 kept + 1 duplicate; 3 spacing frames skipped
    expect(h.ended()).toBe(1);
    await flush();
    h.runDeferred();
    expect(h.results).toHaveLength(1);
    expect(h.results[0]!.lines.join('\n')).toContain('1 duplicate skipped');
  });

  /** A capturing harness at `spacingMs` that keeps `frames` distinct frames. */
  const frozenHarness = async (spacingMs: number, frames = 3) => {
    const h = harness({
      settings: { frames, cropSize: 16, scale: 1, spacingMs, merge: 'robust' },
    });
    await h.lab.toggle();
    h.lab.capture();
    return h;
  };

  /** Feed repeats of `image` every 33 ms (a 30 Hz XR loop) after `fromMs`, up to and including `toMs`. */
  const repeatUntil = (
    h: ReturnType<typeof harness>,
    image: LabGrab,
    fromMs: number,
    toMs: number
  ) => {
    for (let t = fromMs + 33; t <= toMs; t += 33) {
      h.frame({ ...image, timeMs: t }, t);
    }
  };

  // Why this test matters: a duplicate is never kept, so once the spacing
  // has passed every XR frame repeats the check. A bound in frames ends a
  // burst after 1-2 s of a stalled camera (relocalisation, exposure
  // re-lock) or a very still scene, at any spacing. A stall shorter than
  // 3 s plus the spacing must leave the capture running, and the burst
  // must still fill and merge once new images arrive.
  it.each([0, 100])(
    'keeps capturing through a camera stall shorter than the bound (spacing %i ms)',
    async (spacingMs) => {
      const h = await frozenHarness(spacingMs);
      const frozen = grab(0, 1);
      h.frame(frozen, 0);
      repeatUntil(h, frozen, 0, 3000 + spacingMs);
      // Exactly at the bound is still within it.
      h.frame({ ...frozen, timeMs: 3000 + spacingMs }, 3000 + spacingMs);
      expect(h.ended()).toBe(0);
      expect(h.states.at(-1)).toBe('capturing');
      h.frame(grab(3100 + spacingMs, 2), 3100 + spacingMs);
      h.frame(grab(3300 + 2 * spacingMs, 3), 3300 + 2 * spacingMs);
      expect(h.ended()).toBe(1);
      await flush();
      h.runDeferred();
      expect(h.results).toHaveLength(1);
    }
  );

  // Why this test matters: if the camera image stops advancing, every grab
  // is a duplicate and the burst never fills. Stop AR is disabled while
  // capturing, so without a bound the page would be stuck in capturing.
  // Past 3 s plus the spacing since the last kept frame the capture gives
  // up, and the message says what the page saw (no new image) and both
  // causes it cannot tell apart.
  it.each([0, 100])(
    'gives up when no new camera image arrives for longer than the bound (spacing %i ms)',
    async (spacingMs) => {
      const h = await frozenHarness(spacingMs);
      const frozen = grab(0, 1);
      h.frame(frozen, 0);
      repeatUntil(h, frozen, 0, 3000 + spacingMs);
      expect(h.ended()).toBe(0);
      h.frame({ ...frozen, timeMs: 3001 + spacingMs }, 3001 + spacingMs);
      expect(h.ended()).toBe(1);
      expect(h.states.at(-1)).toBe('idle');
      expect(h.statuses.at(-1)).toEqual([
        'No new camera image for about 3 s: the camera image is not changing ' +
          '(a stalled camera, or a scene too still to tell frames apart). AR ended.',
        'error',
      ]);
    }
  );

  // Why this test matters: the bound runs from the last kept frame, not
  // from the start of the burst or the first duplicate: a new image in the
  // middle of a long run of repeats restarts it, so two stalls each under
  // the bound never add up to a give-up.
  it('restarts the bound at each kept frame', async () => {
    const h = await frozenHarness(0, 4);
    const first = grab(0, 1);
    h.frame(first, 0);
    repeatUntil(h, first, 0, 2900);
    const second = grab(2950, 2);
    h.frame(second, 2950);
    repeatUntil(h, second, 2950, 5900);
    expect(h.ended()).toBe(0);
    expect(h.states.at(-1)).toBe('capturing');
    h.frame({ ...second, timeMs: 5951 }, 5951);
    expect(h.ended()).toBe(1);
    expect(h.statuses.at(-1)?.[0]).toMatch(/the camera image is not changing/);
  });

  // Why this test matters: Save burst encodes PNGs synchronously before the
  // zip writer awaits; deferring lets the browser paint "Saving..." before
  // packing starts. Each outcome (share, download, cancelled, failure) has
  // its own message, and the button unlocks after every one.
  it('defers packing so Saving paints, exports the zip, and reports the outcome', async () => {
    const h = harness({
      exportOutcome: { route: 'share', delivered: true },
    });
    await h.lab.save(); // no result yet -> no-op
    expect(h.exported).toHaveLength(0);

    await h.lab.toggle();
    h.lab.capture();
    for (let i = 0; i < 4; i++) h.frame();
    await flush();
    h.runDeferred();

    vi.mocked(buildBurstExportZip).mockClear();
    const savingPromise = h.lab.save();
    // Until the deferred callback runs, Saving... is shown and no PNG is encoded.
    await settle();
    expect(h.savingStates).toEqual([true]);
    expect(buildBurstExportZip).not.toHaveBeenCalled();
    expect(h.exported).toHaveLength(0);
    h.runDeferred();
    await savingPromise;

    expect(h.exported).toHaveLength(1);
    expect(h.exported[0]!.filename).toMatch(/^burst-lab-.*\.zip$/);
    expect(h.exported[0]!.blob.size).toBeGreaterThan(0);
    expect(h.savingStates).toEqual([true, false]);
    expect(h.statuses.at(-1)).toEqual([
      'Burst zip handed to the share sheet.',
      'info',
    ]);

    for (const [outcome, text] of [
      [{ route: 'download', delivered: true }, 'Burst zip saved.'],
      [{ route: 'share', delivered: false }, 'Burst zip was not saved.'],
    ] as const) {
      const o = harness({ exportOutcome: outcome });
      await o.lab.toggle();
      o.lab.capture();
      for (let i = 0; i < 4; i++) o.frame();
      await flush();
      o.runDeferred();
      const saved = o.lab.save();
      o.runDeferred();
      await saved;
      expect(o.exported).toHaveLength(1);
      expect(o.savingStates).toEqual([true, false]);
      expect(o.statuses.at(-1)).toEqual([text, 'info']);
    }

    const failing = harness({
      exportOutcome: new Error('disk full'),
    });
    await failing.lab.toggle();
    failing.lab.capture();
    for (let i = 0; i < 4; i++) failing.frame();
    await flush();
    failing.runDeferred();
    const failPromise = failing.lab.save();
    failing.runDeferred();
    await failPromise;
    expect(failing.savingStates).toEqual([true, false]);
    expect(failing.statuses.at(-1)).toEqual([
      'Could not save burst: disk full',
      'error',
    ]);
  });

  // Why this test matters: a save holds the burst it packs. A capture
  // started during it would hold a second burst next to the ZIP, over
  // the memory budget, so Capture waits until the save is done. The page
  // disables the button meanwhile; a click that still arrives (a stale
  // tap) changes nothing and shows nothing. A save that fails frees
  // Capture just as one that succeeds, or the lab would be stuck until
  // reload.
  it('refuses to capture while a save is running, and frees it when the save ends or fails', async () => {
    for (const exportOutcome of [undefined, new Error('disk full')]) {
      const h = harness(exportOutcome ? { exportOutcome } : {});
      await h.lab.toggle();
      h.lab.capture();
      for (let i = 0; i < 4; i++) h.frame();
      await flush();
      h.runDeferred();
      expect(h.states.at(-1)).toBe('idle');

      // The burst ended AR; the tester saves it and starts AR again.
      const savingPromise = h.lab.save();
      await settle();
      await h.lab.toggle();
      expect(h.states.at(-1)).toBe('running');
      const statusesBefore = h.statuses.length;
      h.lab.capture();
      expect(h.states.at(-1)).toBe('running');
      expect(h.statuses).toHaveLength(statusesBefore);
      h.runDeferred();
      await savingPromise;
      expect(h.savingStates).toEqual([true, false]);

      h.lab.capture();
      expect(h.states.at(-1)).toBe('capturing');
    }
  });

  // Why this test matters: the default is a burst of whole WebXR camera
  // images, which are not square. Sixteen of them must capture, give a
  // result of the frames' size, and export every frame at full size with
  // the frame size and the uncropped intrinsics in burst.json.
  it('captures, merges and exports 16 whole non-square frames', async () => {
    const h = harness({
      settings: {
        frames: 16,
        cropSize: 'whole',
        scale: 1,
        spacingMs: 0,
        merge: 'denoise',
      },
    });
    await h.lab.toggle();
    h.lab.capture();
    for (let i = 0; i < 16; i++) h.frame(grab(i * 33, i, 24, 40), i * 33);
    await flush();
    h.runDeferred();
    expect(h.results).toHaveLength(1);
    const result = h.results[0]!;
    expect([result.merged.width, result.merged.height]).toEqual([24, 40]);
    expect(result.lines[0]).toContain('16 frames');
    expect(result.lines[0]).toContain('24 x 40 px frames');

    const saved = h.lab.save();
    h.runDeferred();
    await saved;
    expect(h.exported).toHaveLength(1);
    const reader = new ZipReader(new BlobReader(h.exported[0]!.blob));
    const entries = await reader.getEntries();
    const frames = entries.filter((e) => e.filename.startsWith('frames/'));
    expect(frames).toHaveLength(16);
    for (const entry of frames) {
      if (entry.directory) throw new Error('unexpected directory');
      expect(imageInfo(await entry.getData(new Uint8ArrayWriter()))).toEqual({
        type: 'png',
        width: 24,
        height: 40,
      });
    }
    const json = entries.find((e) => e.filename === 'burst.json');
    if (!json || json.directory) throw new Error('missing burst.json');
    const meta = JSON.parse(
      await json.getData(new TextWriter())
    ) as BurstExportJson;
    expect(meta.frameSize).toEqual({ width: 24, height: 40 });
    expect(meta.settings.cropSize).toBe('whole');
    expect(meta.frames[15]!.intrinsics).toEqual({
      fx: 100,
      fy: 100,
      cx: 12,
      cy: 20,
    });
    await reader.close();
  });

  // Why this test matters: a whole-frame burst is about 109 MB at 16
  // frames. Holding the last one for Save while capturing the next would
  // double that, so the new burst's first kept frame drops it: the view
  // turns Save off and a save before the new result does nothing.
  it('drops the last burst when the new burst keeps its first frame', async () => {
    const h = harness();
    await h.lab.toggle();
    h.lab.capture();
    for (let i = 0; i < 4; i++) h.frame();
    await flush();
    h.runDeferred();
    expect(h.results).toHaveLength(1);
    await h.lab.toggle();
    const dropsBefore = h.drops();
    h.lab.capture();
    expect(h.drops()).toBe(dropsBefore);
    h.frame();
    expect(h.drops()).toBe(dropsBefore + 1);
    const saved = h.lab.save();
    h.runDeferred();
    await saved;
    expect(h.exported).toHaveLength(0);
  });

  // Why this test matters: a burst refused at its first frame (the real
  // camera image is over the memory budget) holds nothing new, so the
  // last good burst must stay saveable rather than be lost to a refusal.
  it('keeps the last burst saveable when the next one is refused at its first frame', async () => {
    const options: { settings: LabSettings } = {
      settings: {
        frames: 3,
        cropSize: 16,
        scale: 1,
        spacingMs: 0,
        merge: 'denoise',
      },
    };
    const h = harness(options);
    await h.lab.toggle();
    h.lab.capture();
    for (let i = 0; i < 3; i++) h.frame();
    await flush();
    h.runDeferred();
    expect(h.results).toHaveLength(1);
    await h.lab.toggle();
    options.settings = { ...options.settings, frames: 16, cropSize: 'whole' };
    const dropsBefore = h.drops();
    h.lab.capture();
    h.frame(grab(0, 0, 1080, 2400), 0);
    expect(h.statuses.at(-1)?.[0]).toMatch(/memory budget/);
    expect(h.drops()).toBe(dropsBefore);
    const saved = h.lab.save();
    h.runDeferred();
    await saved;
    expect(h.exported).toHaveLength(1);
  });

  // Why this test matters: the size of the WebXR camera image depends on
  // the device and its orientation. A burst whose frames differ in size
  // (the phone turned mid-burst) must be refused at the frame that
  // differs, with a message that says so: not kept, and not merged. The
  // message starts a sentence, so it starts in upper case.
  it('refuses a burst whose frames differ in size', async () => {
    const h = harness({
      settings: {
        frames: 3,
        cropSize: 'whole',
        scale: 1,
        spacingMs: 0,
        merge: 'denoise',
      },
    });
    await h.lab.toggle();
    h.lab.capture();
    h.frame(grab(0, 0, 24, 40), 0);
    h.frame(grab(33, 1, 24, 40), 33);
    h.frame(grab(66, 2, 40, 24), 66);
    h.frame(grab(99, 3, 24, 40), 99);
    await flush();
    h.runDeferred();
    expect(h.grabs()).toBe(3);
    expect(h.results).toHaveLength(0);
    expect(h.statuses.at(-1)).toEqual([
      'The burst frames differ in size: 24 x 40 px and 40 x 24 px (was the phone turned during the burst?) AR ended.',
      'error',
    ]);
    expect(h.states.at(-1)).toBe('idle');
  });
});
