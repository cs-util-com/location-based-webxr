import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  parsePendingExports,
  withPendingExport,
  withoutPendingExport,
  type PendingExport,
} from './pending-exports';

const name = fc.stringMatching(/^[a-z0-9-]{1,12}$/);
const entry: fc.Arbitrary<PendingExport> = fc.record({
  sessionName: name,
  scenarioName: name,
  recordedAt: fc.integer({ min: 0, max: 2 ** 40 }),
});
const op = fc.oneof(
  entry.map((e) => ({ kind: 'add' as const, e })),
  name.map((n) => ({ kind: 'remove' as const, n }))
);

describe('pending exports (properties)', () => {
  // Why: whatever sequence of notes and removals runs, the list holds each
  // session at most once, holds exactly the sessions added and not removed
  // since, and survives its own file format unchanged.
  it('one entry per session, matches a reference set, round-trips', () => {
    fc.assert(
      fc.property(fc.array(op, { maxLength: 40 }), (ops) => {
        let list: PendingExport[] = [];
        const expected = new Map<string, PendingExport>();
        for (const o of ops) {
          if (o.kind === 'add') {
            list = withPendingExport(list, o.e);
            expected.set(o.e.sessionName, o.e);
          } else {
            list = withoutPendingExport(list, o.n);
            expected.delete(o.n);
          }
        }
        const names = list.map((e) => e.sessionName);
        expect(new Set(names).size).toBe(names.length);
        expect(new Set(names)).toEqual(new Set(expected.keys()));
        const text = JSON.stringify({ version: 1, entries: list });
        expect(parsePendingExports(text)).toEqual(list);
      }),
      { numRuns: 300 }
    );
  });

  // Why: the parser takes whatever is on disk; it must never throw.
  it('never throws on arbitrary text', () => {
    fc.assert(
      fc.property(fc.oneof(fc.string(), fc.json()), (text) => {
        expect(Array.isArray(parsePendingExports(text))).toBe(true);
      }),
      { numRuns: 300 }
    );
  });
  // Why: reading a file must give the same list as noting its entries one
  // by one (one per session, the last note last, capped), whatever repeats
  // the file holds; the reader dedupes with a map, the reference by refold.
  it('reading a file equals noting its entries in order', () => {
    fc.assert(
      fc.property(fc.array(entry, { maxLength: 300 }), (entries) => {
        let expected: PendingExport[] = [];
        for (const e of entries) expected = withPendingExport(expected, e);
        const text = JSON.stringify({ version: 1, entries });
        expect(parsePendingExports(text)).toEqual(expected);
      })
    );
  });
});
