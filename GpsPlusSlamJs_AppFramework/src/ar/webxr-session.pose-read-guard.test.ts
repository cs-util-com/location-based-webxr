/**
 * The XR frame loop's one viewer pose read, when `frame.getViewerPose` throws.
 *
 * Why these tests matter: `onXRFrame` reads the viewer pose once per frame and
 * hands it to every `registerXrFrameUpdate` callback. None of those callbacks
 * (relocalization feed, revisit-correction feed, sun check) guards the read
 * itself, so a throw from it is caught in `onXRFrame` or nowhere: unguarded,
 * it ends the frame before any callback or render runs, every frame it
 * happens on. The WebXR spec allows `InvalidStateError` from that call for a
 * frame that is not active or animating.
 *
 * Scope: `onXRFrame` is taken from the mocked `renderer.setAnimationLoop` and
 * driven directly with hand-made XR frames, like
 * webxr-session.camera-frame.test.ts. In a live session three.js reads the
 * same pose first, unguarded, so these tests pin the loop's own read, not
 * three.js's.
 *
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type * as THREE from 'three';

const hoisted = vi.hoisted(() => ({
  // An EventTarget: with tracking wired, initAR listens for its `reset`.
  referenceSpace: new EventTarget(),
  renderers: [] as {
    setAnimationLoop: { mock: { calls: unknown[][] } };
    render: { mock: { calls: unknown[][] } };
  }[],
}));

// Mock only WebGLRenderer (jsdom has no WebGL context).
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
      getReferenceSpace: vi.fn(() => hoisted.referenceSpace),
    };
    constructor() {
      hoisted.renderers.push(this);
    }
  }
  return { ...actual, WebGLRenderer: MockWebGLRenderer };
});

import {
  initAR,
  resetWebXRState,
  type TrackingSubscribableStore,
} from './webxr-session.js';
import {
  clearXrFrameUpdates,
  registerXrFrameUpdate,
  type XrFrameContext,
} from './xr-frame-loop.js';
import {
  poseLost,
  poseReceived,
  type TrackingSliceState,
} from '../state/tracking-slice.js';
import { clearLogBuffer, getLogBuffer, LogLevel } from '../utils/logger.js';

type FrameLoop = (time: number, frame: unknown) => void;

const MINIMAL_ISOLATION = {
  enableDomOverlay: false,
  enableCameraAccess: false,
  enableDepthSensingFeature: false,
  enableCss3dRenderer: false,
  enableCameraTextureAcquisition: false,
  applyChromiumProjectionLayerWorkaround: false,
};

/** An XR frame with one view at x = 1, y = 1.5, z = -2. */
function goodFrame() {
  return {
    getViewerPose: () => ({
      views: [
        {
          transform: {
            position: { x: 1, y: 1.5, z: -2 },
            orientation: { x: 0, y: 0, z: 0, w: 1 },
          },
        },
      ],
    }),
  };
}

/** An XR frame whose viewer pose read throws, as a stale frame's would. */
function throwingFrame() {
  return {
    getViewerPose: () => {
      throw new DOMException('frame is not active', 'InvalidStateError');
    },
  };
}

/** Records every dispatched action type; the phase never changes. */
function createRecordingStore() {
  const types: string[] = [];
  const store: TrackingSubscribableStore = {
    dispatch: (action) => {
      types.push(action.type);
      return action;
    },
    getState: () => ({
      tracking: {
        phase: 'initializing',
        lastRestartedPayload: null,
      } as TrackingSliceState,
    }),
    subscribe: () => () => undefined,
  };
  return { store, types };
}

function poseReadWarnings(): number {
  return getLogBuffer().filter(
    (e) =>
      e.level === LogLevel.WARN &&
      e.tag === 'WebXR' &&
      e.message.includes('getViewerPose')
  ).length;
}

describe('onXRFrame when the viewer pose read throws', () => {
  let container: HTMLDivElement;
  let loop: FrameLoop;
  let renderCalls: () => number;
  let recording: ReturnType<typeof createRecordingStore>;

  beforeEach(async () => {
    resetWebXRState();
    clearLogBuffer();
    hoisted.renderers.length = 0;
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
    recording = createRecordingStore();
    await initAR(
      container,
      MINIMAL_ISOLATION,
      {},
      { tracking: { store: recording.store } }
    );
    const renderer = hoisted.renderers.at(-1)!;
    loop = renderer.setAnimationLoop.mock.calls[0]?.[0] as FrameLoop;
    renderCalls = () => renderer.render.mock.calls.length;
    recording.types.length = 0; // drop initAR's own resetTracking dispatch
  });

  afterEach(() => {
    resetWebXRState();
    clearXrFrameUpdates();
    vi.unstubAllGlobals();
    container.remove();
  });

  /**
   * Why this test matters: unguarded, the throw ends the frame before any
   * callback or render, so the view freezes and every callback misses the
   * frame. Guarded, the callbacks see the frame as one without a pose, which
   * they already handle, and the loop goes on to the next frame.
   */
  it('hands the callbacks pose null, renders, and keeps the loop going', () => {
    const seen: XrFrameContext[] = [];
    registerXrFrameUpdate((ctx) => seen.push(ctx));

    expect(() => loop(1000, throwingFrame())).not.toThrow();
    expect(seen).toHaveLength(1);
    expect(seen[0]!.pose).toBeNull();
    expect(renderCalls()).toBe(1);

    loop(1016, goodFrame());
    expect(seen).toHaveLength(2);
    expect(seen[1]!.pose).not.toBeNull();
    expect(renderCalls()).toBe(2);
  });

  /**
   * Why this test matters: the read runs once per frame, so a warning per
   * throw would log 60-90 lines a second for as long as the fault lasts. One
   * warning per run of throwing frames still shows each new occurrence.
   */
  it('logs one warning per run of throwing frames, not one per frame', () => {
    loop(1000, throwingFrame());
    loop(1016, throwingFrame());
    loop(1033, throwingFrame());
    expect(poseReadWarnings()).toBe(1);

    loop(1050, goodFrame());
    loop(1066, throwingFrame());
    loop(1083, throwingFrame());
    expect(poseReadWarnings()).toBe(2);
  });

  /**
   * Why this test matters: the per-run latch resets on every good read, so a
   * fault that alternates with good frames would start a new run each time
   * and log once per throwing frame, the same flood the latch exists to
   * stop. A session-wide cap bounds the log for any pattern of throws.
   */
  it('caps the warnings for the session when throws alternate with good reads', () => {
    for (let i = 0; i < 20; i++) {
      loop(1000 + 32 * i, throwingFrame());
      loop(1016 + 32 * i, goodFrame());
    }
    expect(poseReadWarnings()).toBe(5);
  });

  /**
   * Why this test matters: it pins the choice that a throwing read counts as
   * tracking lost, the same as a `null` pose. The callbacks already get
   * `pose: null` for it, so the tracking slice must agree; skipping the
   * tracking update instead would give "no pose" a second meaning that the
   * slice and the callbacks would read differently.
   */
  it('counts a throwing read as tracking lost, like a null pose', () => {
    loop(1000, goodFrame());
    loop(1016, throwingFrame());
    loop(1033, { getViewerPose: () => null });
    expect(recording.types).toEqual([
      poseReceived.type,
      poseLost.type,
      poseLost.type,
    ]);
  });
});
