/**
 * Why these tests matter: the sources are where the perf samples meet the
 * browser and three.js, whose shapes vary (no `performance.memory` outside
 * Chromium, no renderer in the no-AR mode). A missing source must read as
 * null, never as a measured zero, and the frame feed must reach only the
 * current recording's window.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('gps-plus-slam-app-framework/visualization/gps-event-markers', () => ({
  gpsEventVisualizer: {
    getCounts: () => ({ raw: 3, fused: 2, snapshots: 1 }),
  },
}));
vi.mock('../visualization/ref-point-visualizer', () => ({
  refPointVisualizer: { getRefPointCount: () => 4 },
}));
vi.mock('../state/occupancy-grid-provider', () => ({
  getOccupancyGrid: () => null,
}));

import type { XrFrameUpdate } from 'gps-plus-slam-app-framework/ar/xr-frame-loop';
import {
  createBatteryReader,
  readBrowserHeap,
  readClockSkewMs,
  readRecorderSceneCounts,
  readRenderStats,
  wirePerfSampleFrames,
} from './perf-sample-sources';

describe('readRenderStats', () => {
  it('reads draw calls, triangles and the program count', () => {
    expect(
      readRenderStats({
        render: { calls: 12, triangles: 3400 },
        programs: [{}, {}, {}],
      })
    ).toEqual({ drawCalls: 12, triangles: 3400, programs: 3 });
  });

  it('reads no renderer, or a broken counter, as null', () => {
    expect(readRenderStats(null)).toBeNull();
    expect(
      readRenderStats({ render: { calls: Number.NaN, triangles: 1 } })
    ).toBeNull();
  });
});

describe('readBrowserHeap', () => {
  it('reads Chromium performance.memory in MB', () => {
    expect(
      readBrowserHeap({
        memory: {
          usedJSHeapSize: 50 * 1024 * 1024,
          jsHeapSizeLimit: 1024 ** 3,
        },
      })
    ).toEqual({ usedMb: 50, limitMb: 1024 });
  });

  it('reads a browser without performance.memory as null', () => {
    expect(readBrowserHeap({})).toBeNull();
    expect(readBrowserHeap(undefined)).toBeNull();
  });
});

describe('readRecorderSceneCounts', () => {
  it('sums the GPS markers and reads a missing occupancy grid as null', () => {
    expect(readRecorderSceneCounts()).toEqual({
      gpsMarkers: 6,
      refSpheres: 4,
      occupancyCells: null,
    });
  });
});

describe('wirePerfSampleFrames', () => {
  function harness(window: { frame: ReturnType<typeof vi.fn> } | null) {
    let registered: XrFrameUpdate | null = null;
    const unregister = vi.fn();
    const dispose = wirePerfSampleFrames({
      getWindow: () => window as never,
      getRendererInfo: () => ({ render: { calls: 5, triangles: 10 } }),
      register: (fn) => {
        registered = fn;
        return unregister;
      },
    });
    const tick = (dt: number) =>
      registered!({ dt } as Parameters<XrFrameUpdate>[0]);
    return { dispose, tick, unregister };
  }

  it('feeds each frame interval in ms with the render cost', () => {
    const window = { frame: vi.fn() };
    const { tick } = harness(window);
    tick(0.016);
    expect(window.frame).toHaveBeenCalledWith(16, {
      drawCalls: 5,
      triangles: 10,
      programs: null,
    });
  });

  it('does nothing outside a recording and unregisters on dispose', () => {
    const { tick, dispose, unregister } = harness(null);
    expect(() => tick(0.016)).not.toThrow();
    dispose();
    expect(unregister).toHaveBeenCalledTimes(1);
  });
});

describe('readClockSkewMs', () => {
  // Why: the capture clock and Date.now() part when the wall clock steps;
  // the skew is what tells a recording's two time bases apart.
  it('is Date.now() minus the capture clock', () => {
    expect(
      readClockSkewMs({ timeOrigin: 1_000, now: () => 500 }, () => 1_600)
    ).toBe(100);
    expect(readClockSkewMs(undefined, () => 1)).toBeNull();
  });
});

describe('createBatteryReader', () => {
  // Why: the browser answers the battery asynchronously or not at all;
  // until it has answered, and where it never does, the sample says null.
  it('reads the battery once the browser answered, null before and without', async () => {
    const battery = { level: 0.5, charging: true };
    let answer: (b: typeof battery) => void = () => {};
    const read = createBatteryReader({
      getBattery: () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    });
    expect(read()).toBeNull();
    answer(battery);
    await Promise.resolve();
    await Promise.resolve();
    expect(read()).toEqual({ level: 0.5, charging: true });
    // It is the live object: a later level is read as it is then.
    battery.level = 0.4;
    expect(read()).toEqual({ level: 0.4, charging: true });

    expect(createBatteryReader({})()).toBeNull();
    expect(createBatteryReader(undefined)()).toBeNull();
    const refused = createBatteryReader({
      getBattery: () => Promise.reject(new Error('no')),
    });
    await Promise.resolve();
    expect(refused()).toBeNull();
  });
});
