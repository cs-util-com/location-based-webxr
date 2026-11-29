import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  pendingExportsLoaded,
  pendingExportsReducer,
  recoveryEnded,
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
  fc.constant(recoveryEnded())
);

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
          s = pendingExportsReducer(s, a);
          const names = s.entries.map((e) => e.sessionName);
          expect(s.busySession === null || names.includes(s.busySession)).toBe(
            true
          );
          expect(names.every((n) => n.length > 0 && !n.includes('/'))).toBe(
            true
          );
        }
      }),
      { numRuns: 300 }
    );
  });
});
