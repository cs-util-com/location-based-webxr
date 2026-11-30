import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  isPendingExport,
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
// Few scenario names, so the same session name often lives in two of them.
const scenario = fc.constantFrom('a', 'b', 'c');
const op = fc.oneof(
  entry.map((e) => ({ kind: 'add' as const, e })),
  entry.chain((e) =>
    scenario.map((s) => ({
      kind: 'add' as const,
      e: { ...e, scenarioName: s },
    }))
  ),
  fc
    .record({ sessionName: name, scenarioName: scenario })
    .map((r) => ({ kind: 'remove' as const, r }))
);
const keyOf = (r: { scenarioName: string; sessionName: string }) =>
  `${r.scenarioName}/${r.sessionName}`;

/** Values the validator must refuse as a name (a path part). */
const badName = fc.constantFrom<unknown>(
  '',
  '.',
  '..',
  '..x',
  '../up',
  'a/b',
  'a\\b',
  'x'.repeat(201),
  7,
  null,
  undefined
);
/** Values the validator must refuse as `recordedAt`. */
const badTime = fc.constantFrom<unknown>(
  -1,
  Number.NaN,
  Number.POSITIVE_INFINITY,
  '5',
  null,
  undefined
);
/**
 * A valid entry with exactly one field broken (a bad value, or the field
 * missing when the bad value is `undefined`), so each of the validator's
 * per-field checks is exercised on its own, next to entries that pass all
 * the others.
 */
const broken: fc.Arbitrary<Record<string, unknown>> = fc
  .tuple(
    entry,
    fc.oneof(
      badName.map((v) => ['sessionName', v] as const),
      // An empty scenario name is valid: the legacy flat layout.
      badName.filter((v) => v !== '').map((v) => ['scenarioName', v] as const),
      badTime.map((v) => ['recordedAt', v] as const)
    )
  )
  .map(([e, [field, value]]) => {
    const out: Record<string, unknown> = { ...e };
    if (value === undefined) delete out[field];
    else out[field] = value;
    return out;
  });
const item = fc.oneof(
  { arbitrary: entry, weight: 4 },
  { arbitrary: broken, weight: 1 },
  { arbitrary: fc.anything(), weight: 1 }
);

/** A file of `entries`, and the reference read of it: its valid entries noted in order. */
function fileAndReference(entries: unknown[]) {
  const text = JSON.stringify({ version: 1, entries });
  // The reference sees what the file holds, as the reader does.
  const onDisk = (JSON.parse(text) as { entries: unknown[] }).entries;
  const valid = onDisk.filter(isPendingExport);
  let expected: PendingExport[] = [];
  for (const e of valid) expected = withPendingExport(expected, e);
  return { text, valid, expected };
}

describe('pending exports (properties)', () => {
  // Why: whatever sequence of notes and removals runs, the list holds each
  // recording (scenario and session) at most once, holds exactly the ones
  // added and not removed since, and survives its own file format unchanged.
  it('one entry per recording, matches a reference set, round-trips', () => {
    fc.assert(
      fc.property(fc.array(op, { maxLength: 40 }), (ops) => {
        let list: PendingExport[] = [];
        const expected = new Map<string, PendingExport>();
        for (const o of ops) {
          if (o.kind === 'add') {
            list = withPendingExport(list, o.e);
            expected.set(keyOf(o.e), o.e);
          } else {
            list = withoutPendingExport(list, o.r);
            expected.delete(keyOf(o.r));
          }
        }
        const names = list.map(keyOf);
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

  // Why: the validator guards names later used as OPFS path parts; an
  // entry that is valid except for one field must still be refused, and a
  // file holding it must read as the valid entries around it only.
  it('refuses a valid entry broken in exactly one field', () => {
    fc.assert(
      fc.property(entry, broken, (good, bad) => {
        expect(isPendingExport(bad)).toBe(false);
        const text = JSON.stringify({ version: 1, entries: [bad, good, bad] });
        expect(parsePendingExports(text)).toEqual([good]);
      }),
      { numRuns: 300 }
    );
  });

  // Why: reading a file must give the same list as noting its valid entries
  // one by one (one per session, the last note last), whatever repeats,
  // broken entries and junk the file holds; the reader dedupes with a map,
  // the reference by refold. Short files, where repeats are likely.
  it('reading a short file equals noting its valid entries in order', () => {
    fc.assert(
      fc.property(fc.array(item, { maxLength: 60 }), (entries) => {
        const { text, expected } = fileAndReference(entries);
        expect(parsePendingExports(text)).toEqual(expected);
      }),
      { numRuns: 200 }
    );
  });

  // Why: the same equality past the 200-entry cap. The valid part holds
  // more than 200 distinct sessions by construction, so every run crosses
  // the cap (no statistical guard on how the generator happens to spread),
  // and the extra items land at arbitrary positions among them.
  it('reading a file past the cap equals noting its valid entries in order', () => {
    const distinct = fc.uniqueArray(entry, {
      selector: (e) => e.sessionName,
      minLength: 201,
      maxLength: 260,
    });
    const extras = fc.array(fc.tuple(fc.nat(), item), { maxLength: 60 });
    fc.assert(
      fc.property(distinct, extras, (base, extra) => {
        const entries: unknown[] = [...base];
        for (const [at, value] of extra) {
          entries.splice(at % (entries.length + 1), 0, value);
        }
        const { text, valid, expected } = fileAndReference(entries);
        expect(new Set(valid.map((e) => e.sessionName)).size).toBeGreaterThan(
          200
        );
        const read = parsePendingExports(text);
        expect(read).toEqual(expected);
        expect(read).toHaveLength(200);
      }),
      { numRuns: 40 }
    );
  });
});
