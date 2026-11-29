/**
 * Why this property matters: a reader of `logs.txt` trusts its header. For
 * any session length and cap, the file keeps the newest lines, at most the
 * cap, in order, and the header counts exactly the lines it dropped.
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';

import {
  LogLevel,
  type LogEntry,
} from 'gps-plus-slam-app-framework/utils/logger';
import { createSessionLogCollector } from './session-log-collector';

describe('createSessionLogCollector (properties)', () => {
  it('keeps the newest min(n, cap) lines in order and counts the dropped ones', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 300 }),
        fc.integer({ min: 1, max: 120 }),
        (n, cap) => {
          let listener: ((entry: LogEntry) => void) | null = null;
          const collector = createSessionLogCollector({
            subscribe: (fn) => {
              listener = fn;
              return () => {};
            },
            maxLines: cap,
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
          const kept = Math.min(n, cap);
          const dropped = n - kept;
          expect(header).toBe(
            `# ${kept} log lines` +
              (dropped > 0 ? `, ${dropped} older lines dropped` : '')
          );
          expect(lines.filter((line) => line !== '')).toEqual(
            Array.from(
              { length: kept },
              (_, i) => `1970-01-01T00:00:00.000Z DEBUG [P] #${dropped + i}`
            )
          );
        }
      ),
      { numRuns: 100 }
    );
  });
});
