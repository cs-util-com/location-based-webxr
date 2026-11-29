import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  pendingExportsLoaded,
  pendingExportsReducer,
  recoveryEnded,
  recoveryProgressed,
  recoveryStarted,
  type PendingExportsState,
} from './pending-exports-slice';

const name = fc.constantFrom('r-1', 'r-2', 'r-3', '', 'a/b');
const entry = fc.record({
  sessionName: name,
  scenarioName: fc.constantFrom('S', ''),
  recordedAt: fc.oneof(fc.nat(), fc.constant(Number.NaN)),
});
const action = fc.oneof(
  fc.array(entry, { maxLength: 4 }).map((l) => pendingExportsLoaded(l)),
  name.map((n) => recoveryStarted(n)),
  name.map((n) => recoveryEnded(n)),
  fc
    .record({
      sessionName: name,
      filesDone: fc.integer({ min: -1, max: 6 }),
      filesTotal: fc.integer({ min: -1, max: 6 }),
    })
    .map((p) => recoveryProgressed(p))
);

/** An end or a progress that names another session than the busy one. */
function isForeignJobAction(
  a:
    | ReturnType<typeof recoveryEnded>
    | ReturnType<typeof recoveryProgressed>
    | { type: string; payload?: unknown },
  before: PendingExportsState
): boolean {
  if (recoveryEnded.match(a)) return a.payload !== before.busySession;
  if (recoveryProgressed.match(a)) {
    return a.payload.sessionName !== before.busySession;
  }
  return false;
}

describe('pendingExports slice (properties)', () => {
  // Why: whatever the file held and whatever was tapped, the busy row is
  // always a listed row (or none), and every listed row has a safe name.
  it('busy is null or a listed session; entries are always valid', () => {
    fc.assert(
      fc.property(fc.array(action, { maxLength: 30 }), (actions) => {
        let s: PendingExportsState = pendingExportsReducer(undefined, {
          type: '@@init',
        });
        for (const a of actions) {
          const before = s;
          s = pendingExportsReducer(s, a);
          // A job's end or progress only ever touches its own busy row: a
          // late report from another session (an earlier store's job)
          // leaves the state as it was.
          expect(!isForeignJobAction(a, before) || s === before).toBe(true);
          const names = s.entries.map((e) => e.sessionName);
          expect(s.busySession === null || names.includes(s.busySession)).toBe(
            true
          );
          expect(names.every((n) => n.length > 0 && !n.includes('/'))).toBe(
            true
          );
          // A count is shown only on a busy row, and is always in range.
          const pr = s.progress;
          expect(pr === null || s.busySession !== null).toBe(true);
          expect(
            pr === null || (pr.filesDone >= 0 && pr.filesDone <= pr.filesTotal)
          ).toBe(true);
        }
      }),
      { numRuns: 300 }
    );
  });
});
