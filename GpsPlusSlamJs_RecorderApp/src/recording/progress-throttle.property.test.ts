/**
 * Why this test matters: both zip builds (the summary's and the setup
 * screen's) report through this throttle. For ANY sequence of reports at
 * ANY times, it must pass the final file, never pass two reports closer
 * than the interval (except the final one), and pass reports in order.
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { throttleProgress } from './progress-throttle';

describe('throttleProgress (properties)', () => {
  it('spaces passed reports by the interval and always passes the last file', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 20 }),
        fc.array(fc.integer({ min: 0, max: 80 }), {
          minLength: 1,
          maxLength: 20,
        }),
        fc.integer({ min: 1, max: 100 }),
        (total, gaps, intervalMs) => {
          let t = 0;
          const passed: { at: number; done: number }[] = [];
          const on = throttleProgress(
            (r) => passed.push({ at: t, done: r.filesDone }),
            { now: () => t, intervalMs }
          );
          const n = Math.min(gaps.length, total);
          for (let i = 0; i < n; i++) {
            t += gaps[i]!;
            const done = i === n - 1 ? total : i + 1;
            on({ filesDone: done, filesTotal: total, bytesDone: 0 });
          }
          expect(passed.at(-1)!.done).toBe(total);
          for (let i = 1; i < passed.length; i++) {
            expect(passed[i]!.done).toBeGreaterThan(passed[i - 1]!.done);
            const spaced = passed[i]!.at - passed[i - 1]!.at >= intervalMs;
            expect(passed[i]!.done === total || spaced).toBe(true);
          }
        }
      ),
      { numRuns: 200 }
    );
  });
});
