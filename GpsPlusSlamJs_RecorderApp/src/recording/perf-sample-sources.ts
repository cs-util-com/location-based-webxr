/**
 * Where the Recorder's perf samples read their numbers: each XR frame's
 * interval and the main render's cost, the JS heap, the scene's object
 * counts, the clock skew and the battery. The window itself (`perf-sample-window.ts`) is pure; this is the
 * part that touches the frame loop, `renderer.info` and the visualizers.
 *
 * @see perf-sample-sources.ts.md
 */

import {
  registerXrFrameUpdate,
  type XrFrameUpdate,
} from 'gps-plus-slam-app-framework/ar/xr-frame-loop';
import { gpsEventVisualizer } from 'gps-plus-slam-app-framework/visualization/gps-event-markers';
import { refPointVisualizer } from '../visualization/ref-point-visualizer';
import { getOccupancyGrid } from '../state/occupancy-grid-provider';
import type {
  PerfBatteryStats,
  PerfHeapStats,
  PerfRenderStats,
  PerfSampleSources,
  PerfSampleWindow,
} from './perf-sample-window';

const BYTES_PER_MB = 1024 * 1024;

/** The part of three.js's `renderer.info` the samples read. */
export interface RendererInfoLike {
  readonly render: { readonly calls: number; readonly triangles: number };
  readonly programs?: readonly unknown[] | null;
}

const finiteCount = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : null;

/** The main render's cost, or null when there is no renderer to ask. */
export function readRenderStats(
  info: RendererInfoLike | null | undefined
): PerfRenderStats | null {
  if (info === null || info === undefined) return null;
  const drawCalls = finiteCount(info.render.calls);
  const triangles = finiteCount(info.render.triangles);
  if (drawCalls === null || triangles === null) return null;
  return {
    drawCalls,
    triangles,
    programs: Array.isArray(info.programs) ? info.programs.length : null,
  };
}

/** Chromium's `performance.memory`, in MB; null where the browser has none. */
export function readBrowserHeap(perf: unknown): PerfHeapStats | null {
  const memory = (perf as { memory?: unknown } | null | undefined)?.memory as
    { usedJSHeapSize?: unknown; jsHeapSizeLimit?: unknown } | undefined;
  const used = finiteCount(memory?.usedJSHeapSize);
  const limit = finiteCount(memory?.jsHeapSizeLimit);
  if (used === null || limit === null) return null;
  return { usedMb: used / BYTES_PER_MB, limitMb: limit / BYTES_PER_MB };
}

/**
 * The scene's object counts, from the visualizers' own count getters (a
 * scene traversal would cost more the more it measures).
 */
export function readRecorderSceneCounts(): Record<string, number | null> {
  const markers = gpsEventVisualizer.getCounts();
  return {
    gpsMarkers: markers.raw + markers.fused + markers.snapshots,
    refSpheres: refPointVisualizer.getRefPointCount(),
    occupancyCells: getOccupancyGrid()?.size ?? null,
  };
}

/**
 * `Date.now()` minus the capture clock (`performance.timeOrigin +
 * performance.now()`), ms; null without a `performance` clock.
 */
export function readClockSkewMs(
  perf: { readonly timeOrigin: number; now(): number } | undefined,
  dateNow: () => number
): number | null {
  if (perf === undefined) return null;
  const skew = dateNow() - (perf.timeOrigin + perf.now());
  return Number.isFinite(skew) ? skew : null;
}

/** The part of `navigator` the battery reader uses. */
export interface BatteryNavigatorLike {
  readonly getBattery?: () => Promise<PerfBatteryStats>;
}

/**
 * Asks the browser for its battery once and reads it from then on (the
 * browser keeps the object current); null until it answered, and where it
 * has no battery API or refused. One reader per recording.
 */
export function createBatteryReader(
  nav: BatteryNavigatorLike | undefined
): () => PerfBatteryStats | null {
  let battery: PerfBatteryStats | null = null;
  try {
    nav?.getBattery?.().then(
      (answer) => {
        battery = answer;
      },
      () => {}
    );
  } catch {
    // No battery: the samples say null.
  }
  return () =>
    battery === null
      ? null
      : { level: battery.level, charging: battery.charging };
}

/** The Recorder's sources for the window's end-of-window reads. */
export const RECORDER_PERF_SOURCES: PerfSampleSources = {
  readHeap: () => readBrowserHeap(globalThis.performance),
  readSceneCounts: readRecorderSceneCounts,
  readClockSkewMs: () =>
    readClockSkewMs(globalThis.performance, () => Date.now()),
};

export interface PerfSampleFramesDeps {
  /** The current recording's window, or null outside a recording. */
  readonly getWindow: () => PerfSampleWindow | null;
  /** `renderer.info`, read lazily each frame; null without a renderer. */
  readonly getRendererInfo: () => RendererInfoLike | null;
  /** The frame registry (the framework's, by default). */
  readonly register?: (fn: XrFrameUpdate) => () => void;
}

/**
 * Feeds each XR frame into the current window. Registered callbacks run
 * before the frame's image and QR captures, so `renderer.info` still holds
 * the previous frame's main render. Returns the unregister.
 */
export function wirePerfSampleFrames(deps: PerfSampleFramesDeps): () => void {
  const register = deps.register ?? registerXrFrameUpdate;
  return register(({ dt }) => {
    const window = deps.getWindow();
    if (window === null) return;
    window.frame(dt * 1000, readRenderStats(deps.getRendererInfo()));
  });
}
