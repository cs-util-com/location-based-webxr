import { describe, expect, it } from 'vitest';

import {
  buildPerfReport,
  createPerfRecorder,
  createRing,
  reportJson,
  sortedPercentile,
  summarizeFrames,
  type PerfReportInput,
} from './perf-recorder.js';

const DEVICE = {
  userAgent: 'TestPhone/1.0',
  devicePixelRatio: 2,
  screenCss: { width: 400, height: 800 },
  screenDevice: { width: 800, height: 1600 },
  canvasCss: { width: 400, height: 600 },
  canvasDevice: { width: 800, height: 1200 },
  hardwareConcurrency: 8,
  deviceMemoryGb: 4,
  gpuRenderer: 'Test GPU',
  gpuVendor: 'Test Vendor',
  pointer: 'coarse',
} as const;

function sampleInput(
  overrides: Partial<PerfReportInput> = {}
): PerfReportInput {
  const recorder = createPerfRecorder();
  recorder.frame(0, false);
  recorder.drawn({ calls: 10, triangles: 1200 });
  recorder.frame(16, true);
  recorder.frame(48, true);
  return {
    title: 'Sample perf log',
    privacyNote: 'Contains no location.',
    format: 'sample-perf-log/1',
    nowMs: 1000,
    device: DEVICE,
    settings: {
      query: { perf: '1' },
      governorOn: false,
      governor: { slowMs: 50 },
    },
    timeline: recorder.snapshot(),
    now: {
      share: 1,
      mode: 'off',
      averageMs: 24,
      readout: 'frame 24.0 ms',
      drawCost: { calls: 10, triangles: 1200 },
      inventedTrees: 0,
    },
    ...overrides,
  };
}

describe('perf-recorder', () => {
  // Why: bounded rings keep long perf sessions from growing without limit and
  // preserve oldest-first order for replay.
  it('keeps the newest items in order and counts dropped entries', () => {
    const ring = createRing<number>(3);
    for (let i = 1; i <= 5; i++) ring.push(i);
    expect(ring.items()).toEqual([3, 4, 5]);
    expect(ring.dropped()).toBe(2);
    expect(() => createRing(0)).toThrow(RangeError);
  });

  // Why: only chained frames measure frame time; unchained frames after an
  // idle pause start a burst and must not distort frame intervals.
  it('records chained intervals, burst draw costs, and snapshot isolation', () => {
    const recorder = createPerfRecorder();
    recorder.frame(100, false);
    const snapBefore = recorder.snapshot();
    recorder.drawn({ calls: 15, triangles: 2500 });
    recorder.frame(116, true);
    recorder.frame(100, true); // non-increasing: ignored
    recorder.frame(148, true);
    const snap = recorder.snapshot();
    expect(snapBefore.bursts).toEqual([
      { atMs: 100, drawCost: null, slowest: null },
    ]);
    expect(snap.intervals).toEqual([
      [116, 16],
      [148, 32],
    ]);
    expect(snap.bursts).toEqual([
      {
        atMs: 100,
        drawCost: { calls: 15, triangles: 2500 },
        slowest: { atMs: 148, ms: 32, drawCost: null },
      },
    ]);
  });

  // Why: nearest-rank percentiles and summary flags must stay exact so
  // consumers can compare p50/p95/p99 and check replayability.
  it('summarizes frames and computes nearest-rank percentiles', () => {
    expect(sortedPercentile([], 0.5)).toBeUndefined();
    expect(sortedPercentile([10, 20, 30, 40], 0.5)).toBe(20);
    const recorder = createPerfRecorder(undefined, 250);
    recorder.frame(0, false);
    recorder.frame(16, true);
    recorder.frame(516, true);
    const summary = summarizeFrames(recorder.snapshot());
    expect(summary.frames).toBe(2);
    expect(summary.longGaps).toBe(1);
    expect(summary.replayable).toBe(true);
  });

  // Why: other apps (such as the Tour Viewer globe) reuse buildPerfReport with
  // their own title, privacy note, and format tag while keeping reportJson working.
  it('builds a report with custom title, privacy note, and format', () => {
    const report = buildPerfReport(
      sampleInput({
        title: 'Globe perf log',
        privacyNote: 'No location.',
        format: 'globe-perf-log/1',
      })
    );
    expect(report).toContain('Globe perf log\nNo location.');
    expect(report).toContain('== Summary ==');
    expect(report).toContain('== JSON ==');
    expect(reportJson(report)).toMatchObject({ format: 'globe-perf-log/1' });
    // CRLF line endings (e.g. files saved on Windows) must parse the same as LF.
    expect(reportJson(report.replace(/\n/g, '\r\n'))).toMatchObject({
      format: 'globe-perf-log/1',
    });
    expect(() => reportJson('missing marker')).toThrow();
  });
});
