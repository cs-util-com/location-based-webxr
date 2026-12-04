/**
 * Tests for the AR-scoped ref-point view wiring.
 *
 * Why this test matters: round-3 feedback (2026-07-05): the ref-point view
 * subscribers (3D spheres + map markers) were owned by the RECORDING session,
 * so in the AR_READY phase (after Enter AR, before the first recording) the
 * Redux store filled with imported points and no view reacted. This module
 * moves ownership to the AR scope: wire once at Enter AR against the live
 * store, RE-WIRE at every new recording (the reset of the one store, followed
 * through the recording counter), tear down at reset. The recording handlers
 * lose the concern entirely.
 *
 * @vitest-environment jsdom
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockWireRefPointSubscribers, mockWireRefPointMapMarkers } = vi.hoisted(
  () => ({
    mockWireRefPointSubscribers: vi.fn(),
    mockWireRefPointMapMarkers: vi.fn(),
  })
);

vi.mock('../state/ref-point-subscribers', () => ({
  wireRefPointSubscribers: mockWireRefPointSubscribers,
}));

vi.mock('./ref-point-map-markers', () => ({
  wireRefPointMapMarkers: mockWireRefPointMapMarkers,
}));

import { wireRefPointViews } from './ref-point-view-wiring';
import type { RecorderStore } from '../state/recorder-store';

interface FakeStore extends RecorderStore {
  /** The reset at Start Recording: the counter moves, a new session starts. */
  newRecording(startTime?: number): void;
}

function makeStore(startTime?: number): FakeStore {
  const listeners = new Set<() => void>();
  let recordings = 0;
  const stateFor = (start?: number) => ({
    recording: {
      sessionMetadata: start !== undefined ? { startTime: start } : null,
    },
    refPoints: { entries: [] },
    scenario: { currentScenarioName: '' },
    recordingCounter: { value: recordings },
  });
  let state = stateFor(startTime);
  return {
    getState: () => state,
    dispatch: vi.fn(),
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    newRecording(start?: number) {
      recordings += 1;
      state = stateFor(start);
      for (const l of [...listeners]) l();
    },
  } as unknown as FakeStore;
}

/** The store a view was wired against reads the live store's state. */
function readsFrom(arg: unknown, store: RecorderStore): boolean {
  return (arg as RecorderStore).getState() === store.getState();
}

const visualizer = { syncRefPoints: vi.fn() } as never;

describe('wireRefPointViews', () => {
  let unsubscribe3d: ReturnType<typeof vi.fn>;
  let mapWirer: {
    refresh: ReturnType<typeof vi.fn>;
    unsubscribe: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    unsubscribe3d = vi.fn();
    mapWirer = { refresh: vi.fn(), unsubscribe: vi.fn() };
    mockWireRefPointSubscribers.mockReturnValue(unsubscribe3d);
    mockWireRefPointMapMarkers.mockReturnValue(mapWirer);
  });

  it('wires both views against the live store immediately', () => {
    const store = makeStore();
    const getMap = vi.fn(() => null);

    wireRefPointViews(store, { visualizer, getMap });

    expect(mockWireRefPointSubscribers).toHaveBeenCalledTimes(1);
    const [store3d, viz] = mockWireRefPointSubscribers.mock.calls[0]!;
    expect(readsFrom(store3d, store)).toBe(true);
    expect(viz).toBe(visualizer);
    expect(mockWireRefPointMapMarkers).toHaveBeenCalledTimes(1);
    const [storeArg, opts] = mockWireRefPointMapMarkers.mock
      .calls[0] as unknown as [
      unknown,
      { getMap: () => unknown; getStartTime: () => number; dotSizePx?: number },
    ];
    expect(readsFrom(storeArg, store)).toBe(true);
    // F5-A: AR maps use the enlarged 20px markers of the shared renderer.
    expect(opts.dotSizePx).toBe(20);
    expect(opts.getMap).toBeDefined();
  });

  it('re-wires both views at a new recording (the store reset), tearing down the old pair', () => {
    const store = makeStore();
    wireRefPointViews(store, { visualizer, getMap: () => null });

    store.newRecording(1000);

    expect(unsubscribe3d).toHaveBeenCalledTimes(1);
    expect(mapWirer.unsubscribe).toHaveBeenCalledTimes(1);
    expect(mockWireRefPointSubscribers).toHaveBeenCalledTimes(2);
    expect(
      readsFrom(mockWireRefPointSubscribers.mock.calls[1]![0], store)
    ).toBe(true);
    expect(mockWireRefPointMapMarkers).toHaveBeenCalledTimes(2);
  });

  it('does not re-wire on an action that starts no recording', () => {
    const store = makeStore();
    wireRefPointViews(store, { visualizer, getMap: () => null });

    store.dispatch({ type: 'noise' });

    expect(mockWireRefPointSubscribers).toHaveBeenCalledTimes(1);
    expect(unsubscribe3d).not.toHaveBeenCalled();
  });

  it('getStartTime reads the store lazily: MAX before a session, the session start after', () => {
    const store = makeStore(); // no sessionMetadata → everything prior/green
    wireRefPointViews(store, { visualizer, getMap: () => null });

    const opts = mockWireRefPointMapMarkers.mock.calls[0]![1] as {
      getStartTime: () => number;
    };
    expect(opts.getStartTime()).toBe(Number.MAX_SAFE_INTEGER);

    // After the reset the NEW wiring's getStartTime sees the session start.
    store.newRecording(4242);
    const opts2 = mockWireRefPointMapMarkers.mock.calls[1]![1] as {
      getStartTime: () => number;
    };
    expect(opts2.getStartTime()).toBe(4242);
  });

  it('refreshMapMarkers delegates to the CURRENT map wirer (lazy overlay creation hook)', () => {
    const wiring = wireRefPointViews(makeStore(), {
      visualizer,
      getMap: () => null,
    });

    wiring.refreshMapMarkers();

    expect(mapWirer.refresh).toHaveBeenCalledTimes(1);
  });

  it('unsubscribe tears down the active pair and stops following recordings', () => {
    const store = makeStore();
    const wiring = wireRefPointViews(store, {
      visualizer,
      getMap: () => null,
    });

    wiring.unsubscribe();

    expect(unsubscribe3d).toHaveBeenCalledTimes(1);
    expect(mapWirer.unsubscribe).toHaveBeenCalledTimes(1);

    // A later recording must not resurrect the wiring.
    store.newRecording(1);
    expect(mockWireRefPointSubscribers).toHaveBeenCalledTimes(1);
    expect(mockWireRefPointMapMarkers).toHaveBeenCalledTimes(1);
  });
});
