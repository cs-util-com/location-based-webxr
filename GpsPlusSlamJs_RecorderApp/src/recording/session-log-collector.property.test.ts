/**
 * Why this property matters: a reader of `logs.txt` trusts its header. For
 * any session length, cap and head size, the file keeps the first lines and
 * the newest lines in order, at most the cap, marks the gap, and the header
 * counts exactly the lines it dropped.
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';

import {
  LogLevel,
  type LogEntry,
} from 'gps-plus-slam-app-framework/utils/logger';
import {
  createSessionLogCollector,
  droppedMarkerLine,
} from './session-log-collector';

const lineOf = (i: number): string =>
  `1970-01-01T00:00:00.000Z DEBUG [P] #${i}`;

describe('createSessionLogCollector (properties)', () => {
  it('keeps the head and the newest lines in order and counts the dropped ones', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 300 }),
        fc.integer({ min: 1, max: 120 }),
        fc.integer({ min: 0, max: 130 }),
        (n, cap, headOption) => {
          let listener: ((entry: LogEntry) => void) | null = null;
          const collector = createSessionLogCollector({
            subscribe: (fn) => {
              listener = fn;
              return () => {};
            },
            maxLines: cap,
            headLines: headOption,
          });
          for (let i = 0; i < n; i++) {
            listener!({
              timestamp: 0,
              level: LogLevel.DEBUG,
              tag: 'P',
              message: `#${i}`,
            });
          }
          const [header, ...lines] = collector.text().trimEnd().split('\n');
          const head = Math.min(headOption, cap - 1);
          const kept = Math.min(n, cap);
          const dropped = n - kept;
          const headKept = Math.min(n, head);
          const expected = Array.from({ length: headKept }, (_, i) =>
            lineOf(i)
          );
          if (dropped > 0) expected.push(droppedMarkerLine(dropped));
          for (let i = n - (kept - headKept); i < n; i++) {
            expected.push(lineOf(i));
          }
          expect(header).toBe(
            `# ${kept} log lines` +
              (dropped > 0
                ? `, ${dropped} lines dropped after the first ${headKept}`
                : '')
          );
          expect(lines.filter((line) => line !== '')).toEqual(expected);
        }
      ),
      { numRuns: 200 }
    );
  });
});
