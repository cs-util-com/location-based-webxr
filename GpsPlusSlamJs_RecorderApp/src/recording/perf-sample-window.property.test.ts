/**
 * Why these properties matter: a reader sums frames over a recording's
 * perf samples and lines the samples up against its other events. That only
 * works when every elapsed window gives exactly one note (plus the final
 * one), and when each note counts its own window's frames and no other's.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';

import type { DiagnosticNote } from 'gps-plus-slam-app-framework/state';
import {
  PERF_SAMPLE_WINDOW_MS,
  createPerfSampleWindow,
} from './perf-sample-window';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('createPerfSampleWindow (properties)', () => {
  it('writes one note per elapsed window plus the final one, each counting its own frames', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 40 }), {
          minLength: 0,
          maxLength: 8,
        }),
        fc.integer({ min: 0, max: PERF_SAMPLE_WINDOW_MS - 1 }),
        (framesPerWindow, tailMs) => {
          vi.setSystemTime(1_700_000_000_000);
          const notes: DiagnosticNote[] = [];
          const sampler = createPerfSampleWindow({
            dispatchNote: (note) => notes.push(note),
            nowEpochMs: () => Date.now(),
          });
          for (const frames of framesPerWindow) {
            for (let i = 0; i < frames; i++) sampler.frame(16, null);
            vi.advanceTimersByTime(PERF_SAMPLE_WINDOW_MS);
          }
          sampler.frame(16, null);
          vi.advanceTimersByTime(tailMs);
          sampler.finish();

          expect(notes).toHaveLength(framesPerWindow.length + 1);
          expect(notes.map((n) => n.detail['frames'])).toEqual([
            ...framesPerWindow,
            1,
          ]);
          expect(notes.map((n) => n.detail['final'])).toEqual([
            ...framesPerWindow.map(() => false),
            true,
          ]);
          const times = notes.map((n) => n.atMs);
          expect([...times].sort((a, b) => a - b)).toEqual(times);
        }
      ),
      { numRuns: 60 }
    );
  });
});
