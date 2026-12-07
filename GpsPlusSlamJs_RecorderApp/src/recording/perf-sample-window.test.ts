/**
 * Why these tests matter: the perf samples are the only record of how the
 * app ran during a field recording (frame times, render cost, what the scene
 * held). A window that is not reset double-counts, a missed Stop flush loses
 * the last seconds (all of a short recording), and a mode without frames or
 * a renderer must still say so instead of writing zeros that look measured.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DiagnosticNote } from 'gps-plus-slam-app-framework/state';
import {
  PERF_SAMPLE_KIND,
  PERF_SAMPLE_WINDOW_MS,
  createPerfSampleWindow,
  type PerfSampleSources,
} from './perf-sample-window';

function setup(sources: PerfSampleSources = {}) {
  const notes: DiagnosticNote[] = [];
  const sampler = createPerfSampleWindow({
    dispatchNote: (note) => notes.push(note),
    nowEpochMs: () => Date.now(),
    sources,
  });
  return { notes, sampler };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_700_000_000_000);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('createPerfSampleWindow', () => {
  it('writes one note per 10 s window with the frame statistics of that window', () => {
    const { notes, sampler } = setup();
    for (let i = 0; i < 100; i++) sampler.frame(16, null);
    sampler.frame(120, null);
    vi.advanceTimersByTime(PERF_SAMPLE_WINDOW_MS);

    expect(notes).toHaveLength(1);
    const [note] = notes;
    expect(note!.kind).toBe(PERF_SAMPLE_KIND);
    expect(note!.atMs).toBe(1_700_000_000_000 + PERF_SAMPLE_WINDOW_MS);
    expect(note!.detail).toMatchObject({
      windowMs: PERF_SAMPLE_WINDOW_MS,
      frames: 101,
      p50Ms: 16,
      maxMs: 120,
      over33Ms: 1,
      over50Ms: 1,
      over100Ms: 1,
      final: false,
    });
  });

  // Why: the notes are read by eye and diffed between recordings; raw
  // float frame times (16.66666...) would be noise in every field.
  it('rounds p50, p95 and the longest frame to 0.1 ms', () => {
    const { notes, sampler } = setup();
    for (let i = 0; i < 20; i++) sampler.frame(16.66, null);
    sampler.frame(40.04, null);
    vi.advanceTimersByTime(PERF_SAMPLE_WINDOW_MS);

    expect(notes[0]!.detail).toMatchObject({
      p50Ms: 16.7,
      p95Ms: 16.7,
      maxMs: 40,
    });
  });

  // Why: the refresh interval comes from the previous window's p50, a raw
  // float (32.20000000298023 on a device); the note rounds it like the
  // other ms fields, while the dropped-frame estimate keeps the exact value.
  it('rounds the refresh interval to 0.1 ms in the note', () => {
    const { notes, sampler } = setup();
    for (let i = 0; i < 20; i++) sampler.frame(16.66, null);
    vi.advanceTimersByTime(PERF_SAMPLE_WINDOW_MS);
    for (let i = 0; i < 20; i++) sampler.frame(16.66, null);
    vi.advanceTimersByTime(PERF_SAMPLE_WINDOW_MS);

    expect(notes[1]!.detail['refreshIntervalMs']).toBe(16.7);
    expect(notes[1]!.detail['droppedFrames']).toBe(0);
  });

  // A reader infers the frame rate from p50; the first window has no
  // earlier p50, so its dropped-frame estimate is null rather than a guess.
  it('estimates dropped frames from the previous window p50', () => {
    const { notes, sampler } = setup();
    for (let i = 0; i < 10; i++) sampler.frame(16, null);
    vi.advanceTimersByTime(PERF_SAMPLE_WINDOW_MS);
    for (let i = 0; i < 10; i++) sampler.frame(16, null);
    sampler.frame(64, null);
    vi.advanceTimersByTime(PERF_SAMPLE_WINDOW_MS);

    expect(notes[0]!.detail['droppedFrames']).toBeNull();
    expect(notes[1]!.detail['refreshIntervalMs']).toBe(16);
    expect(notes[1]!.detail['droppedFrames']).toBe(3);
  });

  it('resets the counts after each window', () => {
    const { notes, sampler } = setup();
    for (let i = 0; i < 5; i++) sampler.frame(20, null);
    sampler.qrCapture(4);
    sampler.depthSample();
    sampler.qualityVerdict({ accept: false, reason: 'blurry' });
    vi.advanceTimersByTime(PERF_SAMPLE_WINDOW_MS);
    vi.advanceTimersByTime(PERF_SAMPLE_WINDOW_MS);

    expect(notes[1]!.detail).toMatchObject({
      frames: 0,
      p50Ms: null,
      qrCaptures: 0,
      qrCaptureMs: 0,
      depthSamples: 0,
      qualityChecked: 0,
      qualityRejected: 0,
    });
    expect(notes[1]!.detail['rejected:blurry']).toBeUndefined();
  });

  it('flushes the partial window once at finish, and writes nothing after', () => {
    const { notes, sampler } = setup();
    sampler.frame(16, null);
    vi.advanceTimersByTime(3_000);
    sampler.finish();
    sampler.finish();
    sampler.frame(16, null);
    vi.advanceTimersByTime(PERF_SAMPLE_WINDOW_MS * 3);

    expect(notes).toHaveLength(1);
    expect(notes[0]!.detail).toMatchObject({
      windowMs: 3_000,
      frames: 1,
      final: true,
    });
  });

  // The no-AR mode: no frames, no renderer, no heap API. The note still
  // comes, and says "nothing measured" with nulls instead of zeros.
  it('writes frames 0 and null fields without frames, renderer or heap', () => {
    const { notes, sampler } = setup();
    sampler.finish();

    expect(notes).toHaveLength(1);
    expect(notes[0]!.detail).toMatchObject({
      frames: 0,
      p50Ms: null,
      p95Ms: null,
      maxMs: null,
      droppedFrames: null,
      drawCalls: null,
      triangles: null,
      programs: null,
      heapUsedMb: null,
      heapLimitMb: null,
    });
  });

  it('reports the last render statistics, the heap and the scene counts', () => {
    const { notes, sampler } = setup({
      readHeap: () => ({ usedMb: 80.04, limitMb: 4096 }),
      readSceneCounts: () => ({ gpsMarkers: 12, occupancyCells: null }),
    });
    sampler.frame(16, { drawCalls: 10, triangles: 1000, programs: 4 });
    sampler.frame(16, { drawCalls: 30, triangles: 5000, programs: 6 });
    sampler.finish();

    expect(notes[0]!.detail).toMatchObject({
      drawCalls: 30,
      triangles: 5000,
      programs: 6,
      heapUsedMb: 80,
      heapLimitMb: 4096,
      gpsMarkers: 12,
      occupancyCells: null,
    });
  });

  // Why: depth samples are no longer logged one line each (that alone was
  // about a third of a session log); the note's per-window count is now
  // where a reader sees how often they arrived.
  it('counts the depth samples of each window, and none after finish', () => {
    const { notes, sampler } = setup();
    sampler.depthSample();
    sampler.depthSample();
    vi.advanceTimersByTime(PERF_SAMPLE_WINDOW_MS);
    sampler.depthSample();
    sampler.finish();
    sampler.depthSample();

    expect(notes.map((n) => n.detail['depthSamples'])).toEqual([2, 1]);
  });

  it('counts QR captures with their total time and quality rejections per reason', () => {
    const { notes, sampler } = setup();
    sampler.qrCapture(3.25);
    sampler.qrCapture(4.5);
    sampler.qualityVerdict({ accept: true });
    sampler.qualityVerdict({ accept: false, reason: 'blurry' });
    sampler.qualityVerdict({ accept: false, reason: 'blurry' });
    sampler.qualityVerdict({ accept: false, reason: 'Not A Slug!' });
    sampler.qualityVerdict({ accept: false });
    sampler.finish();

    expect(notes[0]!.detail).toMatchObject({
      qrCaptures: 2,
      qrCaptureMs: 7.8,
      qualityChecked: 5,
      qualityRejected: 4,
      'rejected:blurry': 2,
      'rejected:other': 2,
    });
  });

  // Why: a verdict that never analysed the frame (no worker, a frame that
  // did not decode, an analysis that threw) is accepted to keep recording;
  // counted as checked it would make a broken gate look like a lenient one.
  it('counts fail-open verdicts apart from the checked ones, per reason', () => {
    const { notes, sampler } = setup();
    sampler.qualityVerdict({ accept: true });
    sampler.qualityVerdict({ accept: true, reason: 'fail-open' });
    sampler.qualityVerdict({ accept: true, reason: 'decode-failed' });
    sampler.qualityVerdict({ accept: true, reason: 'decode-failed' });
    sampler.qualityVerdict({ accept: true, reason: 'analyze-error' });
    sampler.finish();

    expect(notes[0]!.detail).toMatchObject({
      qualityChecked: 1,
      qualityRejected: 0,
      qualityFailOpen: 4,
      'failOpen:fail-open': 1,
      'failOpen:decode-failed': 2,
      'failOpen:analyze-error': 1,
    });
  });

  // A first frame after a tracking reset reports dt 0, and a broken clock
  // can report NaN or a negative interval: neither is a frame time.
  it('ignores zero, negative and non-finite frame intervals', () => {
    const { notes, sampler } = setup();
    sampler.frame(0, null);
    sampler.frame(-5, null);
    sampler.frame(Number.NaN, null);
    sampler.frame(Number.POSITIVE_INFINITY, null);
    sampler.frame(16, null);
    sampler.finish();

    expect(notes[0]!.detail['frames']).toBe(1);
  });

  // A source that throws (a lost context, a visualizer mid-teardown) costs
  // its fields, never the sample.
  it('keeps writing when a source throws', () => {
    const { notes, sampler } = setup({
      readHeap: () => {
        throw new Error('gone');
      },
      readSceneCounts: () => {
        throw new Error('gone');
      },
    });
    sampler.finish();

    expect(notes).toHaveLength(1);
    expect(notes[0]!.detail['heapUsedMb']).toBeNull();
  });

  it('keeps its timer when a dispatch throws', () => {
    let calls = 0;
    const sampler = createPerfSampleWindow({
      dispatchNote: () => {
        calls++;
        throw new Error('store gone');
      },
      nowEpochMs: () => Date.now(),
    });
    vi.advanceTimersByTime(PERF_SAMPLE_WINDOW_MS * 2);
    sampler.finish();

    expect(calls).toBe(3);
  });

  // Why: a revisit switch costs main-thread time; the sample next to it
  // must say how many there were and the worst, so a hitch can be put
  // down to one. A window without one says null, never a measured 0 ms.
  it('counts revisit switches and keeps the longest apply', () => {
    const { notes, sampler } = setup();
    sampler.revisitSwitch(3.21);
    sampler.revisitSwitch(7.5);
    vi.advanceTimersByTime(PERF_SAMPLE_WINDOW_MS);
    sampler.finish();
    expect(notes[0]!.detail).toMatchObject({
      revisitSwitches: 2,
      revisitApplyMsMax: 7.5,
    });
    expect(notes[1]!.detail).toMatchObject({
      revisitSwitches: 0,
      revisitApplyMsMax: null,
    });
  });

  // Why: a GPS fix stamped far from the capture clock pairs with the
  // wrong pose; the sample keeps the largest gap seen, either way.
  it('keeps the largest gap between a fix time and its arrival', () => {
    const { notes, sampler } = setup();
    sampler.gpsFix(1_000, 1_120);
    sampler.gpsFix(2_000, 1_700);
    sampler.gpsFix(Number.NaN, 1_000);
    vi.advanceTimersByTime(PERF_SAMPLE_WINDOW_MS);
    sampler.finish();
    expect(notes[0]!.detail.fixClockGapMaxMs).toBe(300);
    expect(notes[1]!.detail.fixClockGapMaxMs).toBeNull();
  });

  // Why: the clock skew and the battery explain a run that went wrong
  // late (a clock step, a phone throttling on low battery); where the
  // browser does not answer they read as null.
  it('reads the clock skew and the battery, null where absent', () => {
    const withAll = setup({
      readClockSkewMs: () => -12.34,
      readBattery: () => ({ level: 0.42, charging: false }),
    });
    withAll.sampler.finish();
    expect(withAll.notes[0]!.detail).toMatchObject({
      clockSkewMs: -12.3,
      batteryLevel: 0.42,
      charging: false,
    });
    const without = setup({ readBattery: () => null });
    without.sampler.finish();
    expect(without.notes[0]!.detail).toMatchObject({
      clockSkewMs: null,
      batteryLevel: null,
      charging: null,
    });
  });
});
