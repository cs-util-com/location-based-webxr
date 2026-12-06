/**
 * Tests for the QR recording wiring (WS-2 producer + WS-5 consumer composition).
 *
 * Why this matters: this module is where the load-bearing decisions land — the
 * producer's clock MUST be performance.now() (open topic A: epoch ms would
 * silently mis-pair the depth as-of join), the camera-frame source carries the
 * configured cadence + capture size, detections dispatch RAW into the current
 * store, and the debug viz follows the store. The framework producer/controller
 * are mocked (covered by their own tests); these tests isolate the wiring.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const {
  mockCreateQrDetectionController,
  mockCreateBarcodeDetectorFrontEnd,
  capturedProducerDeps,
  fakeProducer,
} = vi.hoisted(() => {
  const fakeProducer = {
    offerFrame: vi.fn(),
    reset: vi.fn(),
    dispose: vi.fn(),
    isBusy: vi.fn(() => false),
    status: 'idle',
  };
  const capturedProducerDeps: { current: Record<string, unknown> | null } = {
    current: null,
  };
  return {
    fakeProducer,
    capturedProducerDeps,
    mockCreateQrDetectionController: vi.fn((deps: Record<string, unknown>) => {
      capturedProducerDeps.current = deps;
      return fakeProducer;
    }),
    mockCreateBarcodeDetectorFrontEnd: vi.fn(() => ({
      detect: vi.fn().mockResolvedValue(null),
    })),
  };
});

const { mockStartCapture, mockStopCapture, mockGetCurrentArPose } = vi.hoisted(
  () => ({
    mockStartCapture: vi.fn(),
    mockStopCapture: vi.fn(),
    // ARPose shape ({position:{x,y,z}, orientation:{x,y,z,w}}); a known value
    // distinct from any depth-sample pose so tests can prove Option A. Return type
    // is the `… | null` union so a test can simulate "no pose yet".
    mockGetCurrentArPose: vi.fn(
      (): {
        position: { x: number; y: number; z: number };
        orientation: { x: number; y: number; z: number; w: number };
      } | null => ({
        position: { x: 7, y: 8, z: 9 },
        orientation: { x: 0, y: 0, z: 0, w: 1 },
      })
    ),
  })
);

const {
  mockCreateQrTrackingController,
  capturedTrackingConfig,
  capturedTrackingInstance,
} = vi.hoisted(() => {
  const capturedTrackingConfig: {
    current: Record<string, unknown> | null;
  } = { current: null };
  const capturedTrackingInstance: {
    current: {
      reset: ReturnType<typeof vi.fn>;
      dispose: ReturnType<typeof vi.fn>;
      isBusy: ReturnType<typeof vi.fn>;
    } | null;
  } = { current: null };
  return {
    capturedTrackingConfig,
    capturedTrackingInstance,
    mockCreateQrTrackingController: vi.fn((config: Record<string, unknown>) => {
      capturedTrackingConfig.current = config;
      const instance = {
        offerFrame: vi.fn(),
        reset: vi.fn(),
        dispose: vi.fn(),
        isBusy: vi.fn(() => false),
        status: 'idle',
      };
      capturedTrackingInstance.current = instance;
      return instance;
    }),
  };
});

vi.mock('gps-plus-slam-app-framework/ar/qr/qr-tracking-controller', () => ({
  createQrTrackingController: mockCreateQrTrackingController,
}));

const { mockDebugController, mockCreateQrDebugController, capturedDebugDeps } =
  vi.hoisted(() => {
    const mockDebugController = { update: vi.fn(), dispose: vi.fn() };
    const capturedDebugDeps: { current: Record<string, unknown> | null } = {
      current: null,
    };
    return {
      mockDebugController,
      capturedDebugDeps,
      mockCreateQrDebugController: vi.fn((deps: Record<string, unknown>) => {
        capturedDebugDeps.current = deps;
        return mockDebugController;
      }),
    };
  });

vi.mock('gps-plus-slam-app-framework/ar/qr/qr-detection-controller', () => ({
  createQrDetectionController: mockCreateQrDetectionController,
}));
vi.mock('gps-plus-slam-app-framework/ar/qr/qr-frontend', () => ({
  createBarcodeDetectorFrontEnd: mockCreateBarcodeDetectorFrontEnd,
}));
vi.mock('gps-plus-slam-app-framework/ar/webxr-session', () => ({
  startCameraFrameCapture: mockStartCapture,
  stopCameraFrameCapture: mockStopCapture,
  getCurrentArPose: mockGetCurrentArPose,
}));
vi.mock('./qr-debug-controller', () => ({
  createQrDebugController: mockCreateQrDebugController,
}));
vi.mock('../state/recorder-store', () => ({
  recordQrDetection: vi.fn((entry: unknown) => ({
    type: 'qrDetected/recordQrDetection',
    payload: entry,
  })),
}));

import { createSlamAppStore } from 'gps-plus-slam-app-framework/state';
import { NullStorageBackend } from 'gps-plus-slam-app-framework/storage';
import { wireQrRecording } from './wire-qr-recording';
import { MAX_VOTED_LOCKS_PER_CODE } from 'gps-plus-slam-app-framework/ar/qr/qr-vote-budget';

// `recordGpsEvent` is licence-gated. Creating a store is the documented
// activation path, and it is what production does at boot.
createSlamAppStore({ storageBackend: new NullStorageBackend() });

// --- A fake store with a recording counter ---------------------------------

interface FakeStore {
  getState: () => {
    recording: { latestDepthSample: unknown };
    qrDetected: { maxHistory: number; markers: Record<string, unknown> };
    recordingCounter: { value: number };
  };
  dispatch: ReturnType<typeof vi.fn>;
  subscribe: (listener: () => void) => () => void;
  emit: () => void;
  /** The reset Start Recording dispatches: the counter moves. */
  newRecording: () => void;
}

function makeStore(
  latestDepthSample: unknown = null,
  zero: { lat: number; lon: number } | null = null
): FakeStore {
  const listeners = new Set<() => void>();
  let recordings = 0;
  const emit = (): void => {
    for (const l of [...listeners]) l();
  };
  return {
    getState: () => ({
      recording: { latestDepthSample },
      qrDetected: { maxHistory: 100, markers: {} },
      gpsData: zero === null ? null : { zero },
      recordingCounter: { value: recordings },
    }),
    dispatch: vi.fn(),
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    emit,
    newRecording: () => {
      recordings += 1;
      emit();
    },
  };
}

const qr = {
  enabled: true,
  intervalMs: 125,
  captureSize: 1024,
  // These wiring tests cover the RAW-recording mode; the level-consuming
  // mode has its own suite around qr-level-source.
  useLevels: false,
};

// Manual requestAnimationFrame so the F3 coalescing is deterministic in tests:
// callbacks queue and only run when flushRaf() is called.
let rafQueue: Array<() => void> = [];
function flushRaf(): void {
  const q = rafQueue;
  rafQueue = [];
  for (const cb of q) cb();
}

/** No GPS alignment yet — the state a session is in before its first fix,
 *  and the one these wiring tests care about (they assert plumbing, not
 *  minting). */
const NO_ALIGNMENT = () => ({
  alignmentMatrix: null,
  zero: null,
  alignmentSampleCount: 0,
});

describe('wireQrRecording', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    capturedProducerDeps.current = null;
    rafQueue = [];
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('drops synthetic votes until the session zero exists', () => {
    // Why this test matters (PR #385 review): `recordGpsEvent` silently
    // no-ops until the session zero exists, so votes cast before the first
    // real GPS fix - locking onto a previously-authored code indoors, at the
    // start of an authoring walk - land nowhere. Counting them anyway
    // permanently under-reported `alignmentSampleCount`, which can decline a
    // session that really did have enough real fixes at the
    // MIN_ALIGNMENT_SAMPLES gate. The budget must not be charged either.
    const store = makeStore(null, null); // no zero yet
    const ref = store;
    wireQrRecording({
      store: ref as never,
      getArWorldGroup: () => null,
      pageLocation: { hostname: 'localhost' },
      qr: { ...qr, useLevels: true },
      setProducer: vi.fn(),
      readAlignment: NO_ALIGNMENT,
    });

    const config = capturedTrackingConfig.current!;
    (config.onDetection as (e: { text: string }) => void)({ text: 'code-a' });
    (config.dispatchVotes as (v: unknown[]) => void)([{}, {}, {}, {}]);

    expect(store.dispatch).not.toHaveBeenCalled();
  });

  it('caps synthetic votes per code instead of voting on every locked frame', () => {
    // Why this test matters (PR #385 review): `onLocked` fires on every
    // successful DETECTION once locked, not once per lock transition, so at
    // the camera-frame cadence one previously-authored code in view injected
    // four synthetic GPS points several times a second, unbounded. Those
    // points pin the alignment centroid to the poster - and this alignment is
    // what `qr-anchor-mint` mints every OTHER code against, so the pinned
    // centroid propagates one code's error into every new `qr/<id>.json`.
    // The TourViewer capped this in its own M4 review; the recorder wired the
    // same controller with no cap at all.
    const store = makeStore(null, { lat: 50.1, lon: 8.2 });
    const ref = store;
    wireQrRecording({
      store: ref as never,
      getArWorldGroup: () => null,
      pageLocation: { hostname: 'localhost' },
      qr: { ...qr, useLevels: true },
      setProducer: vi.fn(),
      readAlignment: NO_ALIGNMENT,
    });

    const config = capturedTrackingConfig.current!;
    (config.onDetection as (e: { text: string }) => void)({ text: 'code-a' });
    // Far more locked frames than the budget allows.
    for (let i = 0; i < MAX_VOTED_LOCKS_PER_CODE + 25; i += 1) {
      (config.dispatchVotes as (v: unknown[]) => void)([{}, {}, {}, {}]);
    }

    // Four correspondences per allowed batch, and not one more.
    expect(store.dispatch).toHaveBeenCalledTimes(MAX_VOTED_LOCKS_PER_CODE * 4);
  });

  it('tells the controller whether the votes were cast', () => {
    // Why this test matters: the controller asks the deferred anchors to
    // re-place at once only when a lock's votes were cast. A dropped batch
    // (no code named yet, no session zero, a spent budget) corrected
    // nothing, so answering "cast" for it would move content in view for
    // no reason.
    const answer = (zero: { lat: number; lon: number } | null) => {
      const store = makeStore(null, zero);
      const ref = store;
      wireQrRecording({
        store: ref as never,
        getArWorldGroup: () => null,
        pageLocation: { hostname: 'localhost' },
        qr: { ...qr, useLevels: true },
        setProducer: vi.fn(),
        readAlignment: NO_ALIGNMENT,
      });
      const config = capturedTrackingConfig.current!;
      const dispatchVotes = config.dispatchVotes as (v: unknown[]) => unknown;
      return { config, dispatchVotes };
    };

    const unnamed = answer({ lat: 50.1, lon: 8.2 });
    expect(unnamed.dispatchVotes([{}, {}, {}, {}])).toBe(false);

    const noZero = answer(null);
    (noZero.config.onDetection as (e: { text: string }) => void)({
      text: 'code-a',
    });
    expect(noZero.dispatchVotes([{}, {}, {}, {}])).toBe(false);

    const budget = answer({ lat: 50.1, lon: 8.2 });
    (budget.config.onDetection as (e: { text: string }) => void)({
      text: 'code-a',
    });
    const answers = Array.from({ length: MAX_VOTED_LOCKS_PER_CODE + 1 }, () =>
      budget.dispatchVotes([{}, {}, {}, {}])
    );
    expect(answers.slice(0, MAX_VOTED_LOCKS_PER_CODE)).toEqual(
      Array.from({ length: MAX_VOTED_LOCKS_PER_CODE }, () => true)
    );
    expect(answers[MAX_VOTED_LOCKS_PER_CODE]).toBe(false);
  });

  it('lets the frame stamp the record and the frame source own the cadence', () => {
    // Why this test matters: since QR perf plan M4 the record's timestamp is the
    // FRAME's epoch capture time (performance.timeOrigin + xrTime, the depth
    // stream's clock - see captured-camera-frame.test.ts), which is what the
    // as-of size join keys on. A clock override on the producer would only
    // drive its scheduler, which never throttles at minIntervalMs 0, so none is
    // passed (M4 review finding 7).
    const ref = makeStore();
    wireQrRecording({
      store: ref as never,
      getArWorldGroup: () => null,
      pageLocation: { hostname: 'localhost' },
      qr,
      setProducer: vi.fn(),
      readAlignment: NO_ALIGNMENT,
    });
    const deps = capturedProducerDeps.current!;
    expect(deps).not.toHaveProperty('now');
    expect(deps.minIntervalMs).toBe(0);
  });

  it('starts camera-frame capture with the configured cadence + capture size', () => {
    const ref = makeStore();
    wireQrRecording({
      store: ref as never,
      getArWorldGroup: () => null,
      pageLocation: { hostname: 'localhost' },
      qr,
      setProducer: vi.fn(),
      readAlignment: NO_ALIGNMENT,
    });
    expect(mockStartCapture).toHaveBeenCalledWith({
      intervalMs: 125,
      captureSize: 1024,
      wantsFrame: expect.any(Function),
    });
  });

  /**
   * Why this test matters (QR perf plan 2026-09-23, M3): while the producer is
   * still detecting, a captured frame would be read back from the GPU, copied
   * and dropped. The capture veto must follow the producer's busy state.
   */
  it('vetoes captures while the RAW producer is busy', () => {
    const ref = makeStore();
    wireQrRecording({
      store: ref as never,
      getArWorldGroup: () => null,
      pageLocation: { hostname: 'localhost' },
      qr,
      setProducer: vi.fn(),
      readAlignment: NO_ALIGNMENT,
    });
    const { wantsFrame } = mockStartCapture.mock.calls[0]![0] as {
      wantsFrame: () => boolean;
    };
    fakeProducer.isBusy.mockReturnValue(false);
    expect(wantsFrame()).toBe(true);
    fakeProducer.isBusy.mockReturnValue(true);
    expect(wantsFrame()).toBe(false);
    fakeProducer.isBusy.mockReturnValue(false);
  });

  it('hands the created producer to setProducer (for the pre-initAR frame callback)', () => {
    const setProducer = vi.fn();
    const ref = makeStore();
    wireQrRecording({
      store: ref as never,
      getArWorldGroup: () => null,
      pageLocation: { hostname: 'localhost' },
      qr,
      setProducer,
      readAlignment: NO_ALIGNMENT,
    });
    expect(setProducer).toHaveBeenCalledWith(fakeProducer);
  });

  it('leaves the camera pose to each captured frame; projection still comes from the depth sample', () => {
    // Why this test matters (QR perf plan 2026-09-23, M4): the pose a detection
    // is solved against must be the camera pose of the frame its pixels came
    // from. The framework now pairs every captured frame with that pose, so the
    // Recorder must NOT hand the producer a "pose now" reader (the old Option A
    // read happened after the async decode and trailed the pixels). The
    // projection is per-session and still comes from the depth sample.
    const sample = {
      timestamp: 5,
      cameraPos: [1, 2, 3],
      cameraRot: [0, 0, 0, 1],
      points: [],
      projectionMatrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    };
    const ref = makeStore(sample);
    wireQrRecording({
      store: ref as never,
      getArWorldGroup: () => null,
      pageLocation: { hostname: 'localhost' },
      qr,
      setProducer: vi.fn(),
      readAlignment: NO_ALIGNMENT,
    });
    const deps = capturedProducerDeps.current!;
    expect(deps).not.toHaveProperty('getCameraPose');
    expect((deps.getProjectionMatrix as () => unknown)()).toBe(
      sample.projectionMatrix
    );
  });

  it('dispatches RAW recordQrDetection into the CURRENT store', () => {
    const store = makeStore();
    const ref = store;
    wireQrRecording({
      store: ref as never,
      getArWorldGroup: () => null,
      pageLocation: { hostname: 'localhost' },
      qr,
      setProducer: vi.fn(),
      readAlignment: NO_ALIGNMENT,
    });
    const deps = capturedProducerDeps.current!;
    const observation = { text: 'x', timestamp: 1 };
    (deps.recordDetection as (o: unknown) => void)(observation);
    expect(store.dispatch).toHaveBeenCalledWith({
      type: 'qrDetected/recordQrDetection',
      payload: observation,
    });
  });

  it('coalesces per-action updates to one per frame (F3) and re-attaches at a new recording', () => {
    const store = makeStore();
    const ref = store;
    wireQrRecording({
      store: ref as never,
      getArWorldGroup: () => null,
      pageLocation: { hostname: 'localhost' },
      qr,
      setProducer: vi.fn(),
      readAlignment: NO_ALIGNMENT,
    });
    // Initial update on wire is synchronous (reflect pre-existing markers).
    expect(mockDebugController.update).toHaveBeenCalledTimes(1);

    // A store change defers to the next frame (not synchronous).
    store.emit();
    expect(mockDebugController.update).toHaveBeenCalledTimes(1);
    flushRaf();
    expect(mockDebugController.update).toHaveBeenCalledTimes(2);

    // Two changes in the SAME frame coalesce into a single update (the F3 win).
    store.emit();
    store.emit();
    flushRaf();
    expect(mockDebugController.update).toHaveBeenCalledTimes(3);

    // A new recording (the reset at Start Recording) reflects immediately
    // (synchronous).
    store.newRecording();
    expect(mockDebugController.update).toHaveBeenCalledTimes(4);

    // The new recording's changes drive the controller too (coalesced).
    store.emit();
    flushRaf();
    expect(mockDebugController.update).toHaveBeenCalledTimes(5);
  });

  /**
   * Why this test matters (QR perf plan 2026-09-23, M3 review finding 6): the
   * capture veto pauses camera frames while a detect - in level mode a level
   * fetch of up to 15 s - is in flight, and the HUD's QR row used to refresh
   * only per camera frame. A recorded detection is a STORE change, so the row
   * must follow the store (coalesced per animation frame) instead.
   */
  it('refreshes the QR state on store changes, once per animation frame', () => {
    const store = makeStore();
    const ref = store;
    const onQrStateChanged = vi.fn();
    wireQrRecording({
      store: ref as never,
      getArWorldGroup: () => null,
      pageLocation: { hostname: 'localhost' },
      qr,
      setProducer: vi.fn(),
      readAlignment: NO_ALIGNMENT,
      onQrStateChanged,
    });
    store.emit();
    store.emit();
    expect(onQrStateChanged).not.toHaveBeenCalled();
    flushRaf();
    expect(onQrStateChanged).toHaveBeenCalledTimes(1);
  });

  /**
   * Why this test matters (D28 revised, 2026-10-02): a code is minted
   * through the first alignment at or after its sighting whose GPS extent
   * reaches the floor (40 m, D34). The store keeps no alignment history, so the feeder must
   * hear of every alignment change - a GPS fix is a store change - or a code
   * left behind is frozen at whatever the save sees, which is the drift the
   * rule exists to avoid. Once per animation frame is enough.
   */
  it('reports store changes to the sighting feeder as alignment changes', () => {
    const live = { count: 5, extentM: 2 };
    let feeder: {
      alignmentFor: (text: string) => { alignmentSampleCount: number };
    } | null = null;
    const store = makeStore();
    const ref = store;
    wireQrRecording({
      store: ref as never,
      getArWorldGroup: () => null,
      pageLocation: { hostname: 'localhost' },
      qr,
      setProducer: vi.fn(),
      readAlignment: () => ({
        alignmentMatrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        zero: { lat: 48, lon: 11 },
        alignmentSampleCount: live.count,
        gpsExtentM: live.extentM,
      }),
      setSightingFeeder: (f) => {
        feeder = f;
      },
    });
    const onPlacement = capturedDebugDeps.current!.onPlacement as (
      text: string,
      placement: unknown,
      timestampMs: number
    ) => void;
    const text = 'https://gps.csutil.com/?qr=x';
    onPlacement(
      text,
      { pose: { position: [1, 2, 3], rotation: [0, 0, 0, 1] }, sizeM: 0.16 },
      1000
    );

    live.count = 50;
    live.extentM = 90;
    store.emit();
    flushRaf();
    live.count = 999;
    live.extentM = 500;

    expect(feeder!.alignmentFor(text).alignmentSampleCount).toBe(50);
  });

  it('dispose() stops capture, disposes the producer, clears it, and disposes the viz', () => {
    const setProducer = vi.fn();
    const ref = makeStore();
    const dispose = wireQrRecording({
      store: ref as never,
      getArWorldGroup: () => null,
      pageLocation: { hostname: 'localhost' },
      qr,
      setProducer,
      readAlignment: NO_ALIGNMENT,
    });

    dispose();
    expect(mockStopCapture).toHaveBeenCalledTimes(1);
    expect(fakeProducer.dispose).toHaveBeenCalledTimes(1);
    expect(setProducer).toHaveBeenLastCalledWith(null);
    expect(mockDebugController.dispose).toHaveBeenCalledTimes(1);
  });
});

// Added with the level-consuming mode (plan M-E, DEC-7). These assert the
// SWITCH, not the fetch — the level source has its own suite.
describe('wireQrRecording — level-consuming mode', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rafQueue = [];
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {});
  });

  it('keeps the thin RAW producer when the switch is off', () => {
    // The default, and what every corpus recording uses: detections recorded,
    // nothing fetched, no synthetic GPS added to the session.
    const ref = makeStore();
    wireQrRecording({
      store: ref as never,
      getArWorldGroup: () => null,
      pageLocation: { hostname: 'localhost' },
      qr,
      setProducer: vi.fn(),
      readAlignment: NO_ALIGNMENT,
    });
    expect(mockCreateQrDetectionController).toHaveBeenCalledTimes(1);
  });

  it('does NOT build the thin producer when the switch is on', () => {
    // Why this test matters: running both would decode every camera frame
    // TWICE on the AR frame path. The tracking controller's detection event
    // carries the raw corners and camera pose precisely so one decode can
    // feed both the vote path and the raw record.
    const ref = makeStore();
    wireQrRecording({
      store: ref as never,
      getArWorldGroup: () => null,
      pageLocation: { hostname: 'localhost' },
      qr: { ...qr, useLevels: true },
      setProducer: vi.fn(),
      readAlignment: NO_ALIGNMENT,
    });
    expect(mockCreateQrDetectionController).not.toHaveBeenCalled();
  });

  it('still starts exactly one camera-frame source in either mode', () => {
    const ref = makeStore();
    wireQrRecording({
      store: ref as never,
      getArWorldGroup: () => null,
      pageLocation: { hostname: 'localhost' },
      qr: { ...qr, useLevels: true },
      setProducer: vi.fn(),
      readAlignment: NO_ALIGNMENT,
    });
    expect(mockStartCapture).toHaveBeenCalledTimes(1);
  });

  it('vetoes captures while the level-consuming controller is busy (incl. its level fetch)', () => {
    const ref = makeStore();
    wireQrRecording({
      store: ref as never,
      getArWorldGroup: () => null,
      pageLocation: { hostname: 'localhost' },
      qr: { ...qr, useLevels: true },
      setProducer: vi.fn(),
      readAlignment: NO_ALIGNMENT,
    });
    const { wantsFrame } = mockStartCapture.mock.calls[0]![0] as {
      wantsFrame: () => boolean;
    };
    const tracking = capturedTrackingInstance.current!;
    expect(wantsFrame()).toBe(true);
    tracking.isBusy.mockReturnValue(true);
    expect(wantsFrame()).toBe(false);
  });

  /**
   * Why this test matters: the perf samples count QR captures and their cost
   * from this hook; a mode that dropped it would report zero captures for a
   * session that scanned all along.
   */
  it.each([false, true])(
    'passes the capture-timing hook to the frame source (levels: %s)',
    (useLevels) => {
      const ref = makeStore();
      const onCaptureTiming = vi.fn();
      wireQrRecording({
        store: ref as never,
        getArWorldGroup: () => null,
        pageLocation: { hostname: 'localhost' },
        qr: { ...qr, useLevels },
        setProducer: vi.fn(),
        readAlignment: NO_ALIGNMENT,
        onCaptureTiming,
      });
      const config = mockStartCapture.mock.calls[0]![0] as {
        onCaptureTiming?: unknown;
      };
      expect(config.onCaptureTiming).toBe(onCaptureTiming);
    }
  );
});

// The level-consuming pipeline's own callbacks — built by the wiring and
// invoked by the framework controller, so nothing else exercises them.
describe('wireQrRecording — the level-consuming callbacks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    capturedTrackingConfig.current = null;
    rafQueue = [];
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {});
  });

  function wireWithLevels(latestDepthSample: unknown) {
    // A session zero, because `recordGpsEvent` no-ops without one and the
    // vote gate refuses to spend the budget on dropped votes (PR #385).
    const store = makeStore(latestDepthSample, { lat: 50.1, lon: 8.2 });
    const ref = store;
    const dispose = wireQrRecording({
      store: ref as never,
      getArWorldGroup: () => null,
      pageLocation: { hostname: 'localhost' },
      qr: { ...qr, useLevels: true },
      setProducer: vi.fn(),
      readAlignment: NO_ALIGNMENT,
    });
    const config = capturedTrackingConfig.current!;
    // The budget is PER CODE, and the controller names the code through
    // `onDetection` before the vote for the same lock.
    (config.onDetection as (e: { text: string }) => void)({
      text: 'https://gps.csutil.com/?qr=x',
    });
    return { store, dispose, config };
  }

  const depthSample = {
    projectionMatrix: [1.5, 0, 0, 0, 0, 2, 0, 0, 0, 0, -1, -1, 0, 0, -0.2, 0],
  };

  it('still writes the RAW observation for every validated DECODE', () => {
    // Why this test matters: decision D-A says a recording stays
    // algorithm-agnostic whatever else the session is doing. Level mode must
    // not quietly stop recording what it saw - and it gets the raw facts from
    // the SAME decode that produced the pose, not a second one.
    const { store, config } = wireWithLevels(depthSample);
    const onRawDetection = config.onRawDetection as (e: unknown) => void;
    onRawDetection({
      text: 'code',
      timestamp: 1234,
      corners: [
        { x: 1, y: 1 },
        { x: 2, y: 1 },
        { x: 2, y: 2 },
        { x: 1, y: 2 },
      ],
      cameraPose: { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
      imageWidth: 640,
      imageHeight: 480,
    });
    expect(store.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'qrDetected/recordQrDetection' })
    );
  });

  // Why this test matters (QR near-frontal pose plan §60, b4b-2): the fused
  // window ignores a native-order frame of a code whose order is known, but
  // a replay can apply that rule only if the recording kept each
  // detection's order source. Old recordings cannot be backfilled.
  it('keeps the corner-order source in the recorded observation', () => {
    const { store, config } = wireWithLevels(depthSample);
    const onRawDetection = config.onRawDetection as (e: unknown) => void;
    onRawDetection({
      text: 'code',
      timestamp: 1234,
      corners: [
        { x: 1, y: 1 },
        { x: 2, y: 1 },
        { x: 2, y: 2 },
        { x: 1, y: 2 },
      ],
      cameraPose: { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
      imageWidth: 640,
      imageHeight: 480,
      orderSource: 'memory',
    });
    expect(store.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({ orderSource: 'memory' }),
      })
    );
  });

  it('records nothing when there is no projection matrix to solve against', () => {
    // A raw observation without one cannot be re-solved later, so writing a
    // partial record would be worse than writing none.
    const { store, config } = wireWithLevels(null);
    const onRawDetection = config.onRawDetection as (e: unknown) => void;
    onRawDetection({
      text: 'code',
      timestamp: 1,
      corners: [],
      cameraPose: { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
      imageWidth: 1,
      imageHeight: 1,
    });
    expect(store.dispatch).not.toHaveBeenCalled();
  });

  it('dispatches every vote of a batch into the current store', () => {
    const { store, config } = wireWithLevels(depthSample);
    const dispatchVotes = config.dispatchVotes as (v: unknown[]) => void;
    dispatchVotes([{ a: 1 }, { a: 2 }, { a: 3 }]);
    expect(store.dispatch).toHaveBeenCalledTimes(3);
  });

  it('derives intrinsics from the depth sample, and refuses without one', () => {
    const withDepth = wireWithLevels(depthSample);
    const getIntrinsics = withDepth.config.getIntrinsics as (
      i: unknown
    ) => unknown;
    expect(getIntrinsics({ width: 640, height: 480 })).not.toBeNull();

    const withoutDepth = wireWithLevels(null);
    const none = withoutDepth.config.getIntrinsics as (i: unknown) => unknown;
    expect(none({ width: 640, height: 480 })).toBeNull();
  });

  it('carries the vote shape the shipped viewer uses', () => {
    const { config } = wireWithLevels(depthSample);
    expect(config.syntheticAccuracyM).toBe(5);
    expect(config.voteBaselineM).toBe(2);
    expect(config.voteCount).toBe(4);
    expect(config.minIntervalMs).toBe(0);
  });
});

// The remaining level-mode seams: the pose solve, the level lookup, and the
// teardown that must stop network work when a session ends.
describe('wireQrRecording — level mode seams', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    capturedTrackingConfig.current = null;
    rafQueue = [];
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {});
  });

  it('solves a pose through the pure-JS PnP backend', () => {
    const ref = makeStore();
    wireQrRecording({
      store: ref as never,
      getArWorldGroup: () => null,
      pageLocation: { hostname: 'localhost' },
      qr: { ...qr, useLevels: true },
      setProducer: vi.fn(),
      readAlignment: NO_ALIGNMENT,
    });
    const config = capturedTrackingConfig.current!;
    const solvePose = config.solvePose as (i: unknown) => unknown;
    // A degenerate quad has no pose; what matters is that a solver is wired
    // at all - without one the call throws rather than returning null.
    expect(() =>
      solvePose({
        imagePoints: [
          { x: 0, y: 0 },
          { x: 0, y: 0 },
          { x: 0, y: 0 },
          { x: 0, y: 0 },
        ],
        sizeM: 0.16,
        intrinsics: { fx: 500, fy: 500, cx: 320, cy: 240 },
        cameraPose: { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
      })
    ).not.toThrow();
  });

  it('routes level lookups through the guarded source', async () => {
    const ref = makeStore();
    wireQrRecording({
      store: ref as never,
      getArWorldGroup: () => null,
      pageLocation: { hostname: 'localhost' },
      qr: { ...qr, useLevels: true },
      setProducer: vi.fn(),
      readAlignment: NO_ALIGNMENT,
    });
    const config = capturedTrackingConfig.current!;
    const fetchLevel = config.fetchLevel as (t: string) => Promise<unknown>;
    // A foreign code must come back as the geo-less placeholder without any
    // network attempt — the guard lives in the source, and this proves the
    // wiring actually goes through it.
    await expect(
      fetchLevel('WIFI:S:CoffeeShop;T:WPA;P:hunter2;;')
    ).resolves.toEqual({ version: 1, qr: {} });
  });

  it('gives the level-consuming controller no pose reader either (the frame carries it)', () => {
    const ref = makeStore();
    wireQrRecording({
      store: ref as never,
      getArWorldGroup: () => null,
      pageLocation: { hostname: 'localhost' },
      qr: { ...qr, useLevels: true },
      setProducer: vi.fn(),
      readAlignment: NO_ALIGNMENT,
    });
    expect(capturedTrackingConfig.current!).not.toHaveProperty('getCameraPose');
  });

  it('stops the frame source and the level source on dispose', () => {
    // The level source holds abortable network work; a session that ended
    // must not leave it running into the next one.
    const setProducer = vi.fn();
    const ref = makeStore();
    const dispose = wireQrRecording({
      store: ref as never,
      getArWorldGroup: () => null,
      pageLocation: { hostname: 'localhost' },
      qr: { ...qr, useLevels: true },
      setProducer,
      readAlignment: NO_ALIGNMENT,
    });
    dispose();
    expect(mockStopCapture).toHaveBeenCalledTimes(1);
    expect(setProducer).toHaveBeenLastCalledWith(null);
  });
});

// Two seams the M-B…M-G review found built but not proven wired. Both are
// one-line delegations, which is exactly why nothing noticed: the code reads
// as obviously correct and does nothing until something calls it.
describe('wireQrRecording — the delegations that make the level path work', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    capturedTrackingConfig.current = null;
    capturedDebugDeps.current = null;
  });

  it('lets the level source, not the controller cache, decide what sticks', async () => {
    // The tracking controller caches whatever `fetchLevel` returns. Left to
    // itself it would cache the geo-less placeholder a failed lookup produces,
    // and the source's retry backoff would never run again for that code - one
    // hiccup at the start of a session, no QR levels for the rest of it.
    //
    // The level object is taken from `fetchLevel` rather than written out
    // here on purpose: the controller passes the very object it awaited
    // (qr-tracking-controller.ts:242,247), and the source's answer is
    // identity-based, so a hand-built look-alike would test a contract that
    // does not exist.
    const ref = makeStore();
    wireQrRecording({
      store: ref as never,
      getArWorldGroup: () => null,
      pageLocation: { hostname: 'localhost' },
      qr: { ...qr, useLevels: true },
      setProducer: vi.fn(),
      readAlignment: NO_ALIGNMENT,
    });

    const config = capturedTrackingConfig.current!;
    const fetchLevel = config.fetchLevel as (t: string) => Promise<unknown>;
    const shouldCache = config.shouldCacheLevel as (level: unknown) => boolean;

    const placeholder = await fetchLevel('WIFI:S:CoffeeShop;T:WPA;P:hunter2;;');
    expect(placeholder).toEqual({ version: 1, qr: {} });
    expect(shouldCache(placeholder)).toBe(false);

    // A level the archive really supplied is final and must stick.
    expect(
      shouldCache({
        version: 1,
        qr: { geo: { latitude: 1, longitude: 2, altitude: 3 } },
      })
    ).toBe(true);
  });

  it('feeds the derived placement into the session sighting fold', () => {
    // One deriver, two consumers: the debug cube and the mint's sighting fold.
    // If this callback is not wired, the recording still LOOKS right on screen
    // and the zip mints nothing at all — the failure only surfaces at save
    // time, on a walk that cannot be repeated.
    let feeder: { accumulator: { codes: () => string[] } } | null = null;
    const ref = makeStore();
    wireQrRecording({
      store: ref as never,
      getArWorldGroup: () => null,
      pageLocation: { hostname: 'localhost' },
      qr,
      setProducer: vi.fn(),
      readAlignment: NO_ALIGNMENT,
      setSightingFeeder: (f) => {
        feeder = f as typeof feeder;
      },
    });

    const onPlacement = capturedDebugDeps.current!.onPlacement as (
      text: string,
      placement: unknown,
      timestampMs: number
    ) => void;
    onPlacement(
      'https://gps.csutil.com/?qr=x',
      {
        pose: {
          position: [1, 2, 3],
          rotation: [0, 0, 0, 1],
        },
        sizeM: 0.21,
      },
      1000
    );

    expect(feeder!.accumulator.codes()).toEqual([
      'https://gps.csutil.com/?qr=x',
    ]);
  });
});

describe('wireQrRecording — teardown in level-consuming mode', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    capturedTrackingConfig.current = null;
    capturedTrackingInstance.current = null;
  });

  it('disposes the tracking controller, not just the thin producer', () => {
    // Why this test matters: in level mode the thin producer is never built,
    // so the teardown must reach the tracking controller. A detection already
    // awaiting its level fetch (a network round trip) must not dispatch
    // detections or UNGATED votes into whatever store is current after the
    // AR session ended. reset() cannot stop it - the pending decode sets its
    // lock state again afterwards; dispose() can (QR near-frontal pose plan
    // §61). stopCameraFrameCapture() stops new frames only.
    const ref = makeStore();
    const dispose = wireQrRecording({
      store: ref as never,
      getArWorldGroup: () => null,
      pageLocation: { hostname: 'localhost' },
      qr: { ...qr, useLevels: true },
      setProducer: vi.fn(),
      readAlignment: NO_ALIGNMENT,
    });

    const tracking = capturedTrackingInstance.current!;
    expect(tracking.dispose).not.toHaveBeenCalled();

    dispose();

    expect(tracking.dispose).toHaveBeenCalledTimes(1);
  });

  it('still disposes the thin producer when levels are off', () => {
    // Why this test matters: the fix must not trade one mode's teardown for
    // the other's. Both modes own a frame sink; both must dispose it.
    const ref = makeStore();
    const dispose = wireQrRecording({
      store: ref as never,
      getArWorldGroup: () => null,
      pageLocation: { hostname: 'localhost' },
      qr,
      setProducer: vi.fn(),
      readAlignment: NO_ALIGNMENT,
    });

    dispose();

    expect(fakeProducer.dispose).toHaveBeenCalledTimes(1);
  });
});

describe('wireQrRecording: the sighting fold and the Start Recording reset', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    capturedDebugDeps.current = null;
  });

  function wireWithFeeder(store = makeStore()) {
    let feeder: { accumulator: { codes: () => string[] } } | null = null;
    const ref = store;
    wireQrRecording({
      store: ref as never,
      getArWorldGroup: () => null,
      pageLocation: { hostname: 'localhost' },
      qr,
      setProducer: vi.fn(),
      readAlignment: NO_ALIGNMENT,
      setSightingFeeder: (f) => {
        feeder = f as typeof feeder;
      },
    });
    const onPlacement = capturedDebugDeps.current!.onPlacement as (
      text: string,
      placement: unknown,
      timestampMs: number
    ) => void;
    const fold = (text: string, at: number): void => {
      onPlacement(
        text,
        { pose: { position: [1, 2, 3], rotation: [0, 0, 0, 1] }, sizeM: 0.21 },
        at
      );
    };
    return {
      ref,
      get feeder() {
        return feeder!;
      },
      fold,
    };
  }

  it('drops sightings folded before Start Recording', () => {
    // Why this test matters: the accumulator lives for the whole AR session,
    // but the recorded action stream only begins at the store reset. A sighting
    // folded while the user was lining up is real evidence the phone saw - and
    // it is NOT in the zip. Minting from it writes a position into
    // qr/<id>.json that replaying actions/ cannot reproduce, which is exactly
    // what decision D-A forbids, and the visit count on screen would claim
    // walks the recording does not contain.
    const w = wireWithFeeder();
    w.fold('https://gps.csutil.com/?qr=x', 1000);
    expect(w.feeder.accumulator.codes()).toHaveLength(1);

    w.ref.newRecording(); // Start Recording

    expect(w.feeder.accumulator.codes()).toHaveLength(0);
  });

  it('keeps sightings folded after the reset', () => {
    // Why this test matters: the fold must be dropped at a new recording,
    // not on every attach. `followRecordings` calls its callback once
    // immediately and again per recording, so a naive reset would wipe the
    // fold continuously and no anchor would ever be minted.
    const w = wireWithFeeder();
    w.ref.newRecording();
    w.fold('https://gps.csutil.com/?qr=x', 2000);

    expect(w.feeder.accumulator.codes()).toEqual([
      'https://gps.csutil.com/?qr=x',
    ]);
  });

  it('does not reset on the initial attach', () => {
    // Why this test matters: the same guard, from the other side - a sighting
    // folded before any new recording must survive until one starts.
    const w = wireWithFeeder();
    w.fold('https://gps.csutil.com/?qr=x', 500);

    expect(w.feeder.accumulator.codes()).toHaveLength(1);
  });
});

describe('wireQrRecording — synthetic votes must not count as GPS support', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    capturedTrackingConfig.current = null;
    capturedDebugDeps.current = null;
  });

  /** An alignment read that reports a fixed number of stored GPS positions. */
  const alignmentWith = (count: number) => () => ({
    alignmentMatrix: null,
    zero: null,
    alignmentSampleCount: count,
  });

  function wireCounting(count: number) {
    let feeder: {
      accumulator: {
        sightingsIncludingOpen: (
          t: string
        ) => { alignmentSampleCount: number }[];
      };
    } | null = null;
    const ref = makeStore(null, { lat: 50.1, lon: 8.2 });
    wireQrRecording({
      store: ref as never,
      getArWorldGroup: () => null,
      pageLocation: { hostname: 'localhost' },
      qr: { ...qr, useLevels: true },
      setProducer: vi.fn(),
      readAlignment: alignmentWith(count),
      setSightingFeeder: (f) => {
        feeder = f as typeof feeder;
      },
    });
    const fold = (text: string, at: number): void => {
      (
        capturedDebugDeps.current!.onPlacement as (
          t: string,
          p: unknown,
          ts: number
        ) => void
      )(
        text,
        { pose: { position: [1, 2, 3], rotation: [0, 0, 0, 1] }, sizeM: 0.21 },
        at
      );
    };
    return {
      ref,
      fold,
      get feeder() {
        return feeder!;
      },
      config: (() => {
        const config = capturedTrackingConfig.current!;
        (config.onDetection as (e: { text: string }) => void)({ text: TEXT });
        return config;
      })(),
    };
  }

  const TEXT = 'https://gps.csutil.com/?qr=x';

  it('subtracts this session\u2019s own votes from the alignment sample count', () => {
    // Why this test matters: the count is the mint's honesty gate
    // (MIN_ALIGNMENT_SAMPLES) AND it is written into qr/<id>.json as evidence
    // of GPS support. In levels mode the session dispatches four synthetic
    // votes per lock through the SAME recordGpsEvent the real fixes use, so
    // one lock on a previously authored code would clear the gate with zero
    // real fixes - and the published zip would claim GPS support that is
    // really a re-projection of an older code's anchor, including its error.
    const w = wireCounting(10);
    const dispatchVotes = w.config.dispatchVotes as (v: unknown[]) => void;
    dispatchVotes([{ a: 1 }, { a: 2 }, { a: 3 }, { a: 4 }]);

    w.fold(TEXT, 1000);

    expect(
      w.feeder.accumulator.sightingsIncludingOpen(TEXT)[0]?.alignmentSampleCount
    ).toBe(6);
  });

  it('never reports a negative count', () => {
    // Why this test matters: the store's own list is emptied on a reset while
    // a session-long counter is not, so the subtraction can legitimately go
    // past zero. A negative sample count would sail through a `< MIN` gate as
    // "not enough" but is nonsense to write into a file.
    const w = wireCounting(1);
    const dispatchVotes = w.config.dispatchVotes as (v: unknown[]) => void;
    dispatchVotes([{ a: 1 }, { a: 2 }, { a: 3 }, { a: 4 }]);

    w.fold(TEXT, 1000);

    expect(
      w.feeder.accumulator.sightingsIncludingOpen(TEXT)[0]?.alignmentSampleCount
    ).toBe(0);
  });

  it('forgets the vote count when a new recording starts', () => {
    // Why this test matters: the new recording restarts its GPS list from
    // scratch, so votes dispatched into the previous one must stop being
    // subtracted or every count after Start Recording reads too low.
    const w = wireCounting(10);
    const dispatchVotes = w.config.dispatchVotes as (v: unknown[]) => void;
    dispatchVotes([{ a: 1 }, { a: 2 }, { a: 3 }, { a: 4 }]);

    w.ref.newRecording();
    w.fold(TEXT, 2000);

    expect(
      w.feeder.accumulator.sightingsIncludingOpen(TEXT)[0]?.alignmentSampleCount
    ).toBe(10);
  });
});
