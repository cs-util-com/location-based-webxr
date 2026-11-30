/**
 * The recording's perf samples: every 10 s, one `diagnostics/note` of kind
 * `perf-sample` with the frame statistics, render cost, heap, scene counts,
 * QR captures and image-quality rejections of that window, plus one final
 * note for the partial window at Stop.
 *
 * WHY A DIAGNOSTICS NOTE. The replay engine paces `diagnostics/note` by its
 * `atMs`; a new action type would have no timestamp there and zero the
 * replay delay on both sides of every sample.
 *
 * WHY 10 S. Long enough for a p95 to mean something (about 600 frames at
 * 60 Hz), short enough that one stall stays visible against its neighbours.
 *
 * Frame statistics come from the framework's `createFrameHistogram`, one per
 * window, so there is one percentile implementation.
 *
 * @see perf-sample-window.ts.md
 */

import type { DiagnosticNote } from 'gps-plus-slam-app-framework/state';
import { createFrameHistogram } from 'gps-plus-slam-app-framework/utils/frame-histogram';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';

const log = createLogger('PerfSamples');

export const PERF_SAMPLE_KIND = 'perf-sample';
/** One note per this many ms while recording. */
export const PERF_SAMPLE_WINDOW_MS = 10_000;
/** Bins end here; longer frames share the overflow bin (max stays exact). */
const HISTOGRAM_RANGE_MS = 250;
/** A quality-rejection reason kept as its own key; others count as `other`. */
const REASON_SLUG = /^[a-z0-9-]{1,32}$/;
/**
 * Accepted verdicts that never analysed the frame (the worker was missing,
 * the frame did not decode, the analysis threw): counted apart, so
 * `qualityChecked` means frames actually judged.
 */
const FAIL_OPEN_REASONS: ReadonlySet<string> = new Set([
  'fail-open',
  'decode-failed',
  'analyze-error',
]);

/** The main render's cost, from `renderer.info`. */
export interface PerfRenderStats {
  readonly drawCalls: number;
  readonly triangles: number;
  /** Null when the renderer does not list its programs. */
  readonly programs: number | null;
}

/** The JS heap, where the browser reports it (`performance.memory`). */
export interface PerfHeapStats {
  readonly usedMb: number;
  readonly limitMb: number;
}

/** What the sampler reads at the end of each window; each may be absent. */
export interface PerfSampleSources {
  readonly readHeap?: () => PerfHeapStats | null;
  /** Object counts by name, from count getters (never a scene traversal). */
  readonly readSceneCounts?: () => Readonly<Record<string, number | null>>;
}

export interface PerfSampleWindowDeps {
  /** Writes one note into the recording. */
  readonly dispatchNote: (note: DiagnosticNote) => void;
  /** The note's envelope time, epoch ms (the replay engine paces by it). */
  readonly nowEpochMs: () => number;
  readonly sources?: PerfSampleSources;
}

export interface PerfSampleWindow {
  /** One rendered frame: its interval in ms and the main render's cost. */
  frame(intervalMs: number, render: PerfRenderStats | null): void;
  /** One QR camera capture and the ms it took (blit, readback, copy). */
  qrCapture(ms: number): void;
  /** One recorded depth sample. */
  depthSample(): void;
  /** One image-quality verdict. */
  qualityVerdict(verdict: {
    readonly accept: boolean;
    readonly reason?: string | null;
  }): void;
  /** Writes the partial window as the final note and stops. Idempotent. */
  finish(): void;
}

const round1 = (value: number): number => Math.round(value * 10) / 10;
const orNull = (value: number | null): number | null =>
  value !== null && Number.isFinite(value) ? round1(value) : null;

function safeRead<T>(read: (() => T) | undefined, what: string): T | null {
  if (read === undefined) return null;
  try {
    return read();
  } catch (err) {
    log.warn(`Could not read ${what} for the perf sample:`, err);
    return null;
  }
}

type DetailFields = Record<string, number | string | boolean | null>;

function renderFields(render: PerfRenderStats | null): DetailFields {
  return {
    drawCalls: render?.drawCalls ?? null,
    triangles: render?.triangles ?? null,
    programs: render?.programs ?? null,
  };
}

function heapFields(heap: PerfHeapStats | null): DetailFields {
  return {
    heapUsedMb: heap === null ? null : orNull(heap.usedMb),
    heapLimitMb: heap === null ? null : orNull(heap.limitMb),
  };
}

/** A total named `total` and one `<prefix>:<reason>` field per reason. */
function countFields(
  total: string,
  prefix: string,
  counts: ReadonlyMap<string, number>
): DetailFields {
  let sum = 0;
  const fields: DetailFields = {};
  for (const [reason, count] of counts) {
    fields[`${prefix}:${reason}`] = count;
    sum += count;
  }
  return { [total]: sum, ...fields };
}

/** Starts the 10 s windows; call `finish()` at Stop. */
export function createPerfSampleWindow(
  deps: PerfSampleWindowDeps
): PerfSampleWindow {
  const sources = deps.sources ?? {};
  let refreshIntervalMs: number | null = null;
  let finished = false;

  const newHistogram = () =>
    createFrameHistogram({
      rangeMs: HISTOGRAM_RANGE_MS,
      refreshIntervalMs,
    });

  let windowStart = deps.nowEpochMs();
  let histogram = newHistogram();
  let render: PerfRenderStats | null = null;
  let qrCaptures = 0;
  let qrCaptureMs = 0;
  let depthSamples = 0;
  let qualityChecked = 0;
  const rejections = new Map<string, number>();
  const failOpens = new Map<string, number>();

  function emit(final: boolean): void {
    const now = deps.nowEpochMs();
    const stats = histogram.snapshot();
    const heap = safeRead(sources.readHeap, 'the heap');
    const counts = safeRead(sources.readSceneCounts, 'the scene counts');
    const detail: DetailFields = {
      ...(counts ?? {}),
      windowMs: Math.max(0, now - windowStart),
      final,
      frames: stats.count,
      p50Ms: orNull(stats.p50Ms),
      p95Ms: orNull(stats.p95Ms),
      maxMs: orNull(stats.maxMs),
      // The histogram's default thresholds: one missed frame at 30 Hz,
      // about two at 60 Hz, and a visible stall.
      over33Ms: histogram.countOver(33),
      over50Ms: histogram.countOver(50),
      over100Ms: histogram.countOver(100),
      droppedFrames: stats.droppedFrames,
      refreshIntervalMs: orNull(stats.refreshIntervalMs),
      ...renderFields(render),
      ...heapFields(heap),
      qrCaptures,
      qrCaptureMs: round1(qrCaptureMs),
      depthSamples,
      qualityChecked,
      ...countFields('qualityRejected', 'rejected', rejections),
      ...countFields('qualityFailOpen', 'failOpen', failOpens),
    };
    try {
      deps.dispatchNote({ kind: PERF_SAMPLE_KIND, atMs: now, detail });
    } catch (err) {
      log.warn('Could not record the perf sample:', err);
    }

    // The next window's dropped-frame estimate rests on this window's p50:
    // a steady display renders most frames at its refresh interval.
    if (stats.p50Ms !== null && stats.p50Ms > 0) {
      refreshIntervalMs = stats.p50Ms;
    }
    windowStart = now;
    histogram = newHistogram();
    qrCaptures = 0;
    qrCaptureMs = 0;
    depthSamples = 0;
    qualityChecked = 0;
    rejections.clear();
    failOpens.clear();
  }

  const timer = setInterval(() => emit(false), PERF_SAMPLE_WINDOW_MS);

  return {
    frame(intervalMs, stats) {
      if (finished) return;
      if (!(Number.isFinite(intervalMs) && intervalMs > 0)) return;
      histogram.push(intervalMs);
      if (stats !== null) render = stats;
    },
    qrCapture(ms) {
      if (finished || !(Number.isFinite(ms) && ms >= 0)) return;
      qrCaptures++;
      qrCaptureMs += ms;
    },
    depthSample() {
      if (!finished) depthSamples++;
    },
    qualityVerdict(verdict) {
      if (finished) return;
      if (
        verdict.accept &&
        typeof verdict.reason === 'string' &&
        FAIL_OPEN_REASONS.has(verdict.reason)
      ) {
        failOpens.set(verdict.reason, (failOpens.get(verdict.reason) ?? 0) + 1);
        return;
      }
      qualityChecked++;
      if (verdict.accept) return;
      const reason =
        typeof verdict.reason === 'string' && REASON_SLUG.test(verdict.reason)
          ? verdict.reason
          : 'other';
      rejections.set(reason, (rejections.get(reason) ?? 0) + 1);
    },
    finish() {
      if (finished) return;
      finished = true;
      clearInterval(timer);
      emit(true);
    },
  };
}
