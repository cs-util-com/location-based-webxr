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
  omittedMarkerLine,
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

  // Why: the copy bound exists so the clipboard gets what it can carry; it
  // must never overshoot, must keep the header, the session's first and
  // newest lines, must count exactly the lines it leaves out, including
  // the ones the collector itself dropped, and must not leave unused the
  // room the newest lines could have filled.
  it('bounds the copy, keeps the header and both ends, and counts what it leaves out', () => {
    fc.assert(
      fc.property(
        // Long enough sessions that most cases are over the bound.
        fc.array(fc.integer({ min: 0, max: 5000 }), {
          minLength: 15,
          maxLength: 80,
        }),
        fc.integer({ min: 15, max: 100 }),
        // At least one head line, as the default (1000) has: with none, the
        // session's first line is gone before any copy is made.
        fc.integer({ min: 1, max: 110 }),
        fc.integer({ min: 30_000, max: 60_000 }),
        (lengths, cap, headLines, maxChars) => {
          let listener: ((entry: LogEntry) => void) | null = null;
          const collector = createSessionLogCollector({
            subscribe: (fn) => {
              listener = fn;
              return () => {};
            },
            maxLines: cap,
            headLines,
          });
          const n = lengths.length;
          lengths.forEach((len, i) =>
            listener!({
              timestamp: 0,
              level: LogLevel.DEBUG,
              tag: 'P',
              message: `#${i}:${'x'.repeat(len)}`,
            })
          );
          const full = collector.text();
          const copy = collector.text(maxChars);
          const fullLines = full.trimEnd().split('\n');
          const lines = copy.trimEnd().split('\n');
          expect(copy.length).toBeLessThanOrEqual(maxChars);
          // A text that fits is copied whole; only a longer one is cut.
          expect(copy === full).toBe(full.length <= maxChars);
          // The edge: a bound of exactly its length still copies it whole.
          expect(collector.text(full.length)).toBe(full);
          expect(collector.text(full.length - 1)).not.toBe(full);
          fc.pre(full.length > maxChars);
          expect(lines[0]).toBe(fullLines[0]);
          expect(lines[1]).toBe(fullLines[1]);
          expect(lines.at(-1)).toBe(fullLines.at(-1));
          const marker = lines.findIndex((l) => l.includes('left out'));
          const shown = [...lines.slice(1, marker), ...lines.slice(marker + 1)];
          const numbers = shown.map((l) => Number(/ #(\d+):/.exec(l)![1]));
          // The start and the newest lines, each in session order.
          const startCount = marker - 1;
          numbers.slice(0, startCount).forEach((v, i) => expect(v).toBe(i));
          const tail = numbers.slice(startCount);
          tail.forEach((v, i) => expect(v).toBe(n - tail.length + i));
          expect(lines[marker]).toBe(omittedMarkerLine(n - shown.length));
          expect(lines.filter((l) => l.startsWith('# '))).toHaveLength(2);
          // The end uses its budget: the next newest line it left out would
          // not have fitted. The budget reserves the widest marker (every
          // session line left out), so the check counts that one. The line
          // before the end is the dropped marker instead when every newest
          // line the collector kept is in the copy.
          const next = fullLines[fullLines.length - 1 - tail.length]!;
          const usedWithWidestMarker =
            copy.length - lines[marker]!.length + omittedMarkerLine(n).length;
          const nextWouldFit =
            !next.startsWith('# ') &&
            usedWithWidestMarker + next.length + 1 <= maxChars;
          expect(nextWouldFit).toBe(false);
        }
      ),
      { numRuns: 150 }
    );
  });
});
