/**
 * A render that throws inside a live AR session.
 *
 * Why these tests matter: three.js asks the XR session for the next frame only
 * after the frame callback has returned, so one throw that leaves the callback
 * ends the loop: the AR view freezes, tracking and recording stop with it, and
 * nothing tells the user. A material patch whose three.js chunk is gone throws
 * in every render, so this is the usual shape of such an error, not a rare one.
 *
 * Isolated like webxr-session.camera-frame.test.ts: WebGLRenderer is mocked and
 * `onXRFrame` is taken from `renderer.setAnimationLoop`. The frames are run by
 * a copy of three.js's rule (`WebGLAnimation`): the next one is requested only
 * after the callback returned.
 *
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type * as THREE from 'three';

interface FakeRenderer {
  render: ReturnType<typeof vi.fn>;
  xr: { updateCamera: ReturnType<typeof vi.fn> };
  setAnimationLoop: { mock: { calls: unknown[][] } };
}

const hoisted = vi.hoisted(() => ({
  renderers: [] as unknown[],
}));

vi.mock('three', async (importOriginal) => {
  const actual = await importOriginal<typeof THREE>();
  class MockWebGLRenderer {
    domElement = document.createElement('canvas');
    setPixelRatio = vi.fn();
    setSize = vi.fn();
    render = vi.fn();
    dispose = vi.fn();
    setAnimationLoop = vi.fn();
    xr = {
      enabled: false,
      setSession: vi.fn().mockResolvedValue(undefined),
      getReferenceSpace: vi.fn(() => ({ kind: 'local-floor' })),
      updateCamera: vi.fn(),
    };
    constructor() {
      hoisted.renderers.push(this);
    }
  }
  return { ...actual, WebGLRenderer: MockWebGLRenderer };
});

import { registerFrameUpdate } from './frame-loop.js';
import {
  getCamera,
  getCurrentArPose,
  getScene,
  initAR,
  resetWebXRState,
  type ArSessionCallbacks,
} from './webxr-session.js';

/** An XR frame with the camera at x = `x`. */
const xrFrame = (x: number) => ({
  getViewerPose: () => ({
    views: [
      {
        transform: {
          position: { x, y: 1.5, z: -2 },
          orientation: { x: 0, y: 0, z: 0, w: 1 },
        },
      },
    ],
  }),
});

const FRAME_MS = 1000 / 60;

describe('a render error in a live AR session', () => {
  let container: HTMLDivElement;
  let renderer: FakeRenderer;

  /** Starts a session; returns a runner of `seconds` of frames at 60 Hz. */
  async function start(callbacks: ArSessionCallbacks = {}) {
    await initAR(
      container,
      {
        enableDomOverlay: false,
        enableCameraAccess: false,
        enableDepthSensingFeature: false,
        enableCss3dRenderer: false,
        enableCameraTextureAcquisition: false,
        applyChromiumProjectionLayerWorkaround: false,
      },
      {},
      callbacks
    );
    renderer = hoisted.renderers.at(-1) as FakeRenderer;
    const loop = renderer.setAnimationLoop.mock.calls[0]![0] as (
      time: number,
      frame: unknown
    ) => void;
    let time = 1000;
    let frames = 0;
    let requested = true;
    return (seconds: number) => {
      const until = time + seconds * 1000;
      while (requested && time < until) {
        requested = false;
        frames += 1;
        try {
          loop(time, xrFrame(frames));
          requested = true;
        } catch {
          // As in three.js: no request, so the loop is over.
        }
        time += FRAME_MS;
      }
      return frames;
    };
  }

  beforeEach(() => {
    resetWebXRState();
    hoisted.renderers.length = 0;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    container = document.createElement('div');
    document.body.appendChild(container);
    vi.stubGlobal('navigator', {
      xr: {
        requestSession: vi.fn().mockResolvedValue({
          addEventListener: vi.fn(),
          end: vi.fn().mockResolvedValue(undefined),
        }),
      },
    });
  });

  afterEach(() => {
    resetWebXRState();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    container.remove();
  });

  // Why this test matters: this is the freeze. Tracking and the per-frame
  // callbacks (a recording) must go on while the picture cannot be drawn.
  it('keeps the frame loop, the pose and the frame callbacks alive', async () => {
    const run = await start();
    const ticks = vi.fn();
    registerFrameUpdate(ticks);
    renderer.render.mockImplementation(() => {
      throw new Error('no "#include <common>" to patch after');
    });
    const frames = run(2);
    expect(frames).toBeGreaterThan(100);
    expect(ticks).toHaveBeenCalledTimes(frames);
    expect(getCurrentArPose()?.position.x).toBe(frames);
  });

  // Why this test matters: three.js moves the camera to the phone's pose only
  // inside render(). Without a render the camera would stay where the pause
  // began while the user walks on, and with it the reticle, the taps, a
  // placement and everything that follows the camera.
  it('keeps the camera on the phone while the render is paused', async () => {
    const run = await start();
    const calls: string[] = [];
    renderer.render.mockImplementation(() => {
      calls.push('render');
      throw new Error('broken shader');
    });
    vi.spyOn(getScene()!, 'updateMatrixWorld').mockImplementation(() => {
      calls.push('scene');
    });
    renderer.xr.updateCamera.mockImplementation(() => {
      calls.push('camera');
    });
    // One failed attempt, then paused frames only (the first pause is 250 ms).
    const frames = run(0.2);
    expect(frames).toBeGreaterThan(5);
    // The scene first: updateCamera reads the camera's parents' matrices.
    const paused = Array.from({ length: frames - 1 }, () => [
      'scene',
      'camera',
    ]);
    expect(calls).toEqual(['render', ...paused.flat()]);
    expect(renderer.xr.updateCamera).toHaveBeenLastCalledWith(getCamera());
  });

  // Why this test matters: an object whose matrix update throws fails the
  // render and would fail the paused frames too. One such throw that got out
  // would end the frame loop, and one log line per frame would bury the log.
  it('survives a scene whose matrices cannot be updated', async () => {
    const run = await start();
    const fail = () => {
      throw new Error('broken matrix');
    };
    vi.spyOn(getScene()!, 'updateMatrixWorld').mockImplementation(fail);
    renderer.render.mockImplementation(fail);
    expect(run(2)).toBeGreaterThan(100);
    expect(vi.mocked(console.error).mock.calls.length).toBeLessThan(6);
  });

  // Why this test matters: a frozen or empty view without a word is what the
  // user could not explain. The app must hear of it once, not 60 times a
  // second, and an app whose own handler throws must not bring the freeze back.
  it('tells the host once, with the error, however long it lasts', async () => {
    const error = new Error('broken shader');
    const onRenderError = vi.fn(() => {
      throw new Error('the toast is gone too');
    });
    const run = await start({ onRenderError });
    renderer.render.mockImplementation(() => {
      throw error;
    });
    const frames = run(30);
    expect(frames).toBeGreaterThan(1700);
    expect(onRenderError).toHaveBeenCalledTimes(1);
    expect(onRenderError).toHaveBeenCalledWith(error);
  });

  // Why this test matters: a render that throws leaves an entry on three.js's
  // internal render stack, and the next one allocates its lists one level
  // deeper. Tried again in every frame, that grows without end.
  it('tries again ever more rarely', async () => {
    const run = await start();
    renderer.render.mockImplementation(() => {
      throw new Error('broken shader');
    });
    run(60);
    expect(renderer.render.mock.calls.length).toBeGreaterThan(3);
    expect(renderer.render.mock.calls.length).toBeLessThan(12);
  });

  // Why this test matters: the longest gap between two attempts is how long
  // the picture can stay away after the cause of a long failure is gone. A
  // pause that doubled without end would reach minutes. The gap itself is
  // measured: whether an attempt falls inside a fixed window after the failure
  // is chance, and holds for much longer pauses too.
  it('never waits longer than 15 s for the next attempt', async () => {
    const run = await start();
    let frame = 0;
    registerFrameUpdate(() => {
      frame += 1;
    });
    const attempts: number[] = [];
    renderer.render.mockImplementation(() => {
      attempts.push(frame);
      throw new Error('broken shader');
    });
    run(600);
    const gaps = attempts.slice(1).map((at, i) => at - attempts[i]!);
    const longestS = (Math.max(...gaps) * FRAME_MS) / 1000;
    // An attempt waits for the first frame after its pause: one frame of play.
    expect(Math.abs(longestS - 15)).toBeLessThan(0.03);
  });

  // Why this test matters: an error that passes (a part removed, a texture
  // replaced) must cost a moment, not the rest of the session's picture.
  it('draws every frame again once a render succeeds', async () => {
    const onRenderError = vi.fn();
    const run = await start({ onRenderError });
    renderer.render.mockImplementationOnce(() => {
      throw new Error('once');
    });
    run(1);
    renderer.render.mockClear();
    const before = run(0);
    const after = run(1);
    expect(renderer.render).toHaveBeenCalledTimes(after - before);
    expect(onRenderError).toHaveBeenCalledTimes(1);
  });

  // Why this test matters: only failures in a row may lengthen the pause.
  // Without the reset each passing error of a long session would cost twice
  // the picture of the one before, up to the longest pause.
  it('starts with the short pause again after a success', async () => {
    const run = await start();
    const failOnce = () =>
      renderer.render.mockImplementationOnce(() => {
        throw new Error('once');
      });
    failOnce();
    run(1);
    failOnce();
    const before = renderer.render.mock.calls.length;
    run(0.2);
    expect(renderer.render).toHaveBeenCalledTimes(before + 1);
    run(0.1);
    expect(renderer.render.mock.calls.length).toBeGreaterThan(before + 1);
  });
});
