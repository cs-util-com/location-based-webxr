/**
 * Why these tests matter: the live and replay scenes used to build this stack
 * in two copies whose parity was maintained by comment, and the numbers that
 * must agree (the carve floor, the cube noise floor, the camera-move epsilon,
 * the refresh throttle) are exactly the ones a copy silently loses. These pin
 * the mapping from the options group to the three constructors and the feed,
 * for both variants the two call sites use, and the teardown order.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { calls, mockWarn } = vi.hoisted(() => ({
  calls: [] as string[],
  mockWarn: vi.fn(),
}));

vi.mock('gps-plus-slam-app-framework/ar/occupancy-grid', () => ({
  OccupancyGrid: vi.fn(function (this: { opts: unknown }, opts: unknown) {
    this.opts = opts;
  }),
}));
vi.mock(
  'gps-plus-slam-app-framework/visualization/occupancy-cubes-visualizer',
  () => ({
    OccupancyCubesVisualizer: vi.fn(function (
      this: { parent: unknown; opts: unknown; dispose: () => void },
      parent: unknown,
      opts: unknown
    ) {
      this.parent = parent;
      this.opts = opts;
      this.dispose = vi.fn(() => {
        calls.push('cubes.dispose');
      });
    }),
  })
);
vi.mock('gps-plus-slam-app-framework/visualization/occluder-sink', () => ({
  createOccluderSink: vi.fn(() => ({
    sink: { refresh: vi.fn(), clear: vi.fn() },
    dispose: vi.fn(() => {
      calls.push('occluder.dispose');
    }),
  })),
}));
vi.mock('./wire-occupancy-grid-subscribers', () => ({
  wireOccupancyGridSubscribers: vi.fn(() =>
    vi.fn(() => {
      calls.push('unsubscribe');
    })
  ),
}));
vi.mock('gps-plus-slam-app-framework/utils/logger', () => ({
  createLogger: () => ({
    warn: mockWarn,
    info: vi.fn(),
    debug: vi.fn(),
    error: vi.fn(),
  }),
}));

import { OccupancyGrid } from 'gps-plus-slam-app-framework/ar/occupancy-grid';
import { OccupancyCubesVisualizer } from 'gps-plus-slam-app-framework/visualization/occupancy-cubes-visualizer';
import { createOccluderSink } from 'gps-plus-slam-app-framework/visualization/occluder-sink';
import { wireOccupancyGridSubscribers } from './wire-occupancy-grid-subscribers';
import { NullStorageBackend } from 'gps-plus-slam-app-framework/storage/null-storage-backend';
import { createRecorderStore } from '../state/recorder-store';
import { wireOccupancyStack, type OccupancyStackDeps } from './occupancy-stack';

const arWorldGroup = { name: 'arWorldGroup' } as unknown as never;
const store = {
  getState: () => null,
} as unknown as OccupancyStackDeps['store'];

const liveStore = () =>
  createRecorderStore({ storageBackend: new NullStorageBackend() });

function occupancy(
  overrides: Partial<OccupancyStackDeps['occupancy']> = {}
): OccupancyStackDeps['occupancy'] {
  return {
    cellSizeM: 0.15,
    minConfidence: 3,
    persistentOcclusion: false,
    liveOcclusion: false,
    occluderDebugStyle: 'off',
    occluderMeshMode: 'smooth',
    occluderRadiusM: 0,
    ...overrides,
  };
}

function wirerOptions() {
  return vi.mocked(wireOccupancyGridSubscribers).mock.calls.at(-1)?.[0] as {
    grid: unknown;
    visualizer: { refresh: unknown; clear: unknown };
    occluder: unknown;
    refreshIntervalMs: number;
    refreshOnCameraMoveM: number | undefined;
    onError: (err: unknown) => void;
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  calls.length = 0;
});

describe('wireOccupancyStack', () => {
  it('disposes the cubes and the occluder when the subscriber wiring throws, then rethrows', () => {
    // Why this matters: both call sites treat a throw as best-effort (log,
    // continue) and never get the handle, so the cubes already attached to
    // arWorldGroup and the occluder's mesh + Web Worker would leak per
    // Enter-AR attempt. The pre-extraction replay code disposed them from
    // outer-scope variables; the extraction dropped that (PR #413 review).
    vi.mocked(wireOccupancyGridSubscribers).mockImplementationOnce(() => {
      throw new Error('wiring failed');
    });
    expect(() =>
      wireOccupancyStack({
        arWorldGroup,
        store,
        occupancy: occupancy({ persistentOcclusion: true }),
        depthIntervalMs: 500,
        showCubes: true,
      })
    ).toThrow('wiring failed');
    expect(calls.sort()).toEqual(['cubes.dispose', 'occluder.dispose']);
  });

  it('builds the grid at the carve floor and the cubes on arWorldGroup at the same noise floor', () => {
    const stack = wireOccupancyStack({
      arWorldGroup,
      store,
      occupancy: occupancy(),
      depthIntervalMs: 500,
      showCubes: true,
    });

    expect(OccupancyGrid).toHaveBeenCalledWith({
      cellSizeM: 0.15,
      carveConfidenceThreshold: 3,
    });
    expect(OccupancyCubesVisualizer).toHaveBeenCalledWith(arWorldGroup, {
      minObservations: 3,
      // Before every other see-through overlay (they are at 0 or later), so
      // cubes behind a compass cube or a GPS marker never paint over it.
      renderOrder: -0.5,
    });
    const opts = wirerOptions();
    expect(opts.grid).toBe(stack.grid);
    expect(opts.visualizer).toBe(
      vi.mocked(OccupancyCubesVisualizer).mock.instances[0]
    );
    expect(opts.occluder).toBeUndefined();
    expect(opts.refreshIntervalMs).toBe(500);
    // Cubes are a camera-relative window: one chunk edge, 16 × 0.15 m.
    expect(opts.refreshOnCameraMoveM).toBeCloseTo(2.4, 10);
  });

  it('cubes OFF: no visualizer is allocated, the feed gets a no-op sink, and no epsilon without a window', () => {
    wireOccupancyStack({
      arWorldGroup,
      store,
      occupancy: occupancy(),
      depthIntervalMs: 1000,
      showCubes: false,
    });

    expect(OccupancyCubesVisualizer).not.toHaveBeenCalled();
    const opts = wirerOptions();
    expect(() => {
      (opts.visualizer.refresh as () => void)();
      (opts.visualizer.clear as () => void)();
    }).not.toThrow();
    expect(opts.refreshOnCameraMoveM).toBeUndefined();
  });

  it('a windowed occluder alone still sets the camera-move epsilon; an unbounded one does not', () => {
    wireOccupancyStack({
      arWorldGroup,
      store,
      occupancy: occupancy({ persistentOcclusion: true, occluderRadiusM: 25 }),
      depthIntervalMs: 1000,
      showCubes: false,
    });
    expect(createOccluderSink).toHaveBeenCalledWith(
      arWorldGroup,
      expect.objectContaining({ radiusM: 25 }),
      expect.anything()
    );
    expect(wirerOptions().occluder).toBeDefined();
    expect(wirerOptions().refreshOnCameraMoveM).toBeCloseTo(2.4, 10);

    wireOccupancyStack({
      arWorldGroup,
      store,
      occupancy: occupancy({ persistentOcclusion: true, occluderRadiusM: 0 }),
      depthIntervalMs: 1000,
      showCubes: false,
    });
    expect(wirerOptions().refreshOnCameraMoveM).toBeUndefined();
  });

  // Each of the four settings reaches the occluder under another name, so a
  // dropped or swapped one compiles; the floor must be the grid's carve floor.
  it('maps the occupancy settings onto the occluder, which writes depth', () => {
    wireOccupancyStack({
      arWorldGroup,
      store,
      occupancy: occupancy({
        persistentOcclusion: true,
        minConfidence: 4,
        occluderMeshMode: 'corner-fit',
        occluderDebugStyle: 'matcap',
        occluderRadiusM: 12,
      }),
      depthIntervalMs: 1000,
      showCubes: false,
    });
    expect(createOccluderSink).toHaveBeenCalledTimes(1);
    const options = vi.mocked(createOccluderSink).mock.calls[0]![1];
    expect(options).toMatchObject({
      meshMode: 'corner-fit',
      debugStyle: 'matcap',
      radiusM: 12,
      minConfidence: 4,
    });
    expect(options.occlude ?? true).toBe(true);
    expect(OccupancyGrid).toHaveBeenCalledWith(
      expect.objectContaining({ carveConfidenceThreshold: 4 })
    );
  });

  // The occluder is a mesh, a worker and a re-mesh per depth interval: off
  // must cost none of them, while the grid still feeds the point export.
  it('builds no occluder when persistent occlusion is off, and still feeds the grid', () => {
    const stack = wireOccupancyStack({
      arWorldGroup,
      store,
      occupancy: occupancy({ persistentOcclusion: false }),
      depthIntervalMs: 1000,
      showCubes: false,
    });
    expect(createOccluderSink).not.toHaveBeenCalled();
    expect(wirerOptions().occluder).toBeUndefined();
    expect(wirerOptions().grid).toBe(stack.grid);
  });

  // Why: the style in the options is part of every recording, so the lines
  // must come without changing it, and with the source of their levels.
  it('draws the view coverage in place of the debug style, only when asked', () => {
    const deps = {
      arWorldGroup,
      store: liveStore(),
      occupancy: occupancy({
        persistentOcclusion: true,
        occluderDebugStyle: 'wireframe',
      }),
      depthIntervalMs: 1000,
      showCubes: false,
    } as const;
    const look = () => vi.mocked(createOccluderSink).mock.calls.at(-1)![1];

    expect(wireOccupancyStack(deps).onCapture).toBeNull();
    expect(look().debugStyle).toBe('wireframe');
    expect(look()).not.toHaveProperty('cellLevel');

    const stack = wireOccupancyStack({ ...deps, viewCoverage: true });
    expect(look().debugStyle).toBe('view-coverage');
    expect(look().cellLevel!(1)).toBe(0);
    expect(stack.onCapture).toBeTypeOf('function');
    expect(deps.occupancy.occluderDebugStyle).toBe('wireframe');
    stack.dispose();
    expect(calls.slice(-2)).toEqual(['unsubscribe', 'occluder.dispose']);
  });

  // Why: each new mesh of the lines costs the phone a pause on the main
  // thread. Every depth sample still goes into the grid; only the mesh waits.
  it.each([
    [200, 1000],
    [2500, 2500],
  ])(
    'with depth every %s ms, asks for new lines every %s ms',
    (depth, mesh) => {
      const deps = {
        arWorldGroup,
        store: liveStore(),
        occupancy: occupancy({ persistentOcclusion: true }),
        depthIntervalMs: depth,
        showCubes: false,
      } as const;
      wireOccupancyStack({ ...deps, viewCoverage: true });
      expect(wirerOptions().refreshIntervalMs).toBe(mesh);
      wireOccupancyStack(deps);
      expect(wirerOptions().refreshIntervalMs).toBe(depth);
    }
  );

  // Without a surface there is nothing to draw the count on.
  it('counts nothing without the persistent occluder', () => {
    const stack = wireOccupancyStack({
      arWorldGroup,
      store,
      occupancy: occupancy(),
      depthIntervalMs: 1000,
      showCubes: false,
      viewCoverage: true,
    });
    expect(stack.onCapture).toBeNull();
    expect(createOccluderSink).not.toHaveBeenCalled();
  });

  it('appends the log context to a grid-update failure', () => {
    wireOccupancyStack({
      arWorldGroup,
      store,
      occupancy: occupancy(),
      depthIntervalMs: 1000,
      showCubes: true,
      logContext: 'during replay',
    });
    const err = new Error('boom');
    wirerOptions().onError(err);
    expect(mockWarn).toHaveBeenCalledWith(
      'Occupancy grid update failed during replay',
      err
    );
  });

  it('dispose stops the feed before releasing the cubes and the occluder it fed', () => {
    const stack = wireOccupancyStack({
      arWorldGroup,
      store,
      occupancy: occupancy({ persistentOcclusion: true }),
      depthIntervalMs: 1000,
      showCubes: true,
    });
    stack.dispose();
    expect(calls).toEqual(['unsubscribe', 'cubes.dispose', 'occluder.dispose']);
  });
});
