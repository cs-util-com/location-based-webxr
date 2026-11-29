import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  pendingExportsLoaded,
  pendingExportsReducer,
  recoveryEnded,
  recoveryStarted,
  type PendingExportsState,
} from '../state/pending-exports-slice';
import { describePendingExports } from './pending-exports-view';

const name = fc.constantFrom('r-1', 'r-2', 'r-3');
const action = fc.oneof(
  fc
    .uniqueArray(name, { maxLength: 3 })
    .map((names) =>
      pendingExportsLoaded(
        names.map((n) => ({ sessionName: n, scenarioName: 'S', recordedAt: 1 }))
      )
    ),
  name.map((n) => recoveryStarted(n)),
  name.map((n) => recoveryEnded(n))
);

describe('describePendingExports (properties)', () => {
  // Why: at most one row works at a time, and while it does no button is
  // tappable; the section shows exactly when there are rows.
  it('one busy row at most, all disabled while busy, hidden iff empty', () => {
    fc.assert(
      fc.property(fc.array(action, { maxLength: 25 }), (actions) => {
        let s: PendingExportsState = pendingExportsReducer(undefined, {
          type: '@@init',
        });
        for (const a of actions) {
          s = pendingExportsReducer(s, a);
          const v = describePendingExports(s);
          const busy = v.rows.filter((r) => r.busy).length;
          expect(busy).toBeLessThanOrEqual(1);
          expect(v.rows.every((r) => r.disabled === (busy === 1))).toBe(true);
          expect(v.hidden).toBe(v.rows.length === 0);
        }
      }),
      { numRuns: 300 }
    );
  });
});
