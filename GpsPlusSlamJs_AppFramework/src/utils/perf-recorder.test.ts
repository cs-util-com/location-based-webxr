import { describe, expect, it } from 'vitest';

import {
  buildPerfReport,
  createPerfRecorder,
  createRing,
  reportJson,
  sortedPercentile,
  summarizeFrames,
  type PerfReportInput,
  type PerfSection,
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
      rung: 0,
      setting: { nearM: 400 },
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

  // Why: a perf log is read on another machine to see which rung the
  // governor chose and when; each change must carry the setting it moved to,
  // and a later change to the caller's object must not rewrite the log.
  it('records rung changes with their setting and reports the rung now', () => {
    const recorder = createPerfRecorder();
    const setting = { nearM: 250, farDensity: 0.5 };
    recorder.rungChange({
      atMs: 2500.04,
      from: 0,
      to: 1,
      setting,
      mode: 'thinned',
      averageMs: 61.23,
    });
    setting.nearM = 1;
    const timeline = recorder.snapshot();
    expect(timeline.rungChanges).toEqual([
      {
        atMs: 2500.04,
        from: 0,
        to: 1,
        setting: { nearM: 250, farDensity: 0.5 },
        mode: 'thinned',
        averageMs: 61.23,
      },
    ]);
    expect(timeline.droppedRungChanges).toBe(0);
    const report = buildPerfReport(
      sampleInput({
        timeline,
        now: {
          rung: 1,
          setting: { nearM: 250, farDensity: 0.5 },
          mode: 'thinned',
          averageMs: 41,
          readout: 'frame 41.0 ms',
          drawCost: undefined,
          inventedTrees: 0,
        },
      })
    );
    expect(report).toContain('rung changes 1');
    expect(report).toContain(
      'forests rung 1 (thinned) · nearM 250, farDensity 0.5 · governor average 41.0 ms'
    );
    expect(reportJson(report)).toMatchObject({
      now: { rung: 1, setting: { nearM: 250, farDensity: 0.5 } },
      timeline: {
        rungChanges: [
          {
            atMs: 2500,
            from: 0,
            to: 1,
            setting: { nearM: 250, farDensity: 0.5 },
            mode: 'thinned',
            averageMs: 61.2,
          },
        ],
        droppedRungChanges: 0,
      },
    });
  });

  // Why: once the rung-change ring drops its oldest entry, a replay from the
  // session's start can no longer reproduce the log.
  it('is not replayable once the rung-change ring dropped an entry', () => {
    const recorder = createPerfRecorder({
      intervals: 10,
      bursts: 10,
      rungChanges: 1,
    });
    const change = {
      atMs: 1,
      from: 0,
      to: 1,
      setting: {},
      mode: 'thinned',
      averageMs: 60,
    };
    recorder.rungChange(change);
    expect(summarizeFrames(recorder.snapshot()).replayable).toBe(true);
    recorder.rungChange({ ...change, atMs: 2, from: 1, to: 2 });
    expect(recorder.snapshot().droppedRungChanges).toBe(1);
    expect(summarizeFrames(recorder.snapshot()).replayable).toBe(false);
  });

  // Why: a governor that starts over forgets its verdicts with no frame and
  // maybe no rung change to show for it. A replay needs the place: after which
  // frame, or before the first. A log that lost one cannot be replayed.
  it('logs where the governor started over, and is not replayable without it', () => {
    const recorder = createPerfRecorder({
      intervals: 10,
      bursts: 10,
      rungChanges: 10,
      startOvers: 2,
    });
    recorder.startOver();
    recorder.frame(100, false);
    recorder.frame(116, true);
    recorder.startOver();
    const timeline = recorder.snapshot();
    expect(timeline.startOvers).toEqual([null, 116]);
    expect(timeline.droppedStartOvers).toBe(0);
    expect(summarizeFrames(timeline).replayable).toBe(true);
    expect(
      reportJson(buildPerfReport(sampleInput({ timeline })))
    ).toMatchObject({
      timeline: { startOvers: [null, 116], droppedStartOvers: 0 },
    });

    recorder.startOver();
    const cut = recorder.snapshot();
    expect(cut.startOvers).toEqual([116, 116]);
    expect(summarizeFrames(cut).replayable).toBe(false);
    expect(buildPerfReport(sampleInput({ timeline: cut }))).toContain(
      'replayable no (a ring dropped its oldest entries)'
    );
  });

  // Why: a log keeps every frame as it was, also one the governor was told not
  // to judge (another layer's slowness). A replay cannot tell it apart and
  // would judge it, so the log must not promise the governor's rung changes.
  it('is not replayable once the governor was kept from judging a frame', () => {
    const recorder = createPerfRecorder();
    const report = (governorOn: boolean): string => {
      const input = sampleInput({ timeline: recorder.snapshot() });
      return buildPerfReport({
        ...input,
        settings: { ...input.settings, governorOn },
      });
    };
    recorder.frame(0, false, false); // starts a burst: no frame time to judge
    recorder.frame(16, true);
    recorder.frame(16, true, false); // not after the last: ignored whole
    expect(recorder.snapshot().unjudgedIntervals).toBe(0);
    expect(report(true)).toContain('replayable yes');

    recorder.frame(116, true, false);
    // The line names the count last, so it reads right for one frame time too.
    expect(report(true)).toContain(
      'replayable no (frame times kept from the governor: 1; a replay would judge them)'
    );
    recorder.frame(216, true, false);
    const timeline = recorder.snapshot();
    expect(timeline.intervalCount).toBe(3);
    expect(timeline.unjudgedIntervals).toBe(2);
    expect(summarizeFrames(timeline).replayable).toBe(false);
    expect(report(true)).toContain(
      'replayable no (frame times kept from the governor: 2; a replay would judge them)'
    );
    expect(reportJson(report(true))).toMatchObject({
      summary: { replayable: false },
      timeline: { unjudgedIntervals: 2 },
    });
    // A governor that is off judges nothing, in the replay either.
    expect(summarizeFrames(timeline, false).replayable).toBe(true);
    expect(report(false)).toContain('replayable yes');
    expect(reportJson(report(false))).toMatchObject({
      summary: { replayable: true },
    });
  });

  // Why: an app reports its own subsystem (OsmDemo's forests) beside the
  // frame times; its lines must sit in their own section of the human part,
  // its numbers in the JSON under the section's name, and a line break in a
  // section's text must not open a fake section.
  it('prints extra sections after the readout and keeps their JSON by name', () => {
    const forests: PerfSection = {
      lines: ['switch on · rung 0', 'tiles 12\n== JSON =='],
      json: { on: true, tiles: 12 },
    };
    const report = buildPerfReport(sampleInput({ sections: { forests } }));
    expect(report).toContain(
      '== forests ==\nswitch on · rung 0\ntiles 12 == JSON ==\n'
    );
    expect(report.indexOf('== forests ==')).toBeGreaterThan(
      report.indexOf('== Readout ==')
    );
    expect(reportJson(report)).toMatchObject({
      sections: { forests: { on: true, tiles: 12 } },
    });
    expect(reportJson(buildPerfReport(sampleInput()))).toMatchObject({
      sections: {},
    });
  });
});
