import { describe, expect, it } from 'vitest';
import {
  pendingExportsLoaded,
  pendingExportsReducer,
  recoveryEnded,
  recoveryStarted,
  selectPendingExports,
  type PendingExportsState,
} from './pending-exports-slice';

const a = { sessionName: 'r-1', scenarioName: 'S', recordedAt: 1 };
const b = { sessionName: 'r-2', scenarioName: 'S', recordedAt: 2 };
const init = (): PendingExportsState =>
  pendingExportsReducer(undefined, { type: '@@init' });

describe('pendingExports slice', () => {
  // Why: the list comes from a file; an entry that is not valid must not
  // become a row whose buttons would act on a broken path.
  it('loads only valid entries', () => {
    const s = pendingExportsReducer(
      init(),
      pendingExportsLoaded([
        a,
        { sessionName: '', scenarioName: 'S', recordedAt: 1 },
        b,
      ] as never)
    );
    expect(s.entries).toEqual([a, b]);
  });

  // Why: one recovery at a time (the async-ui guard against a double tap),
  // and only for a session that is actually listed.
  it('starts a recovery once, only for a listed session, until it ends', () => {
    let s = pendingExportsReducer(init(), pendingExportsLoaded([a, b]));
    s = pendingExportsReducer(s, recoveryStarted('nope'));
    expect(s.busySession).toBeNull();
    s = pendingExportsReducer(s, recoveryStarted('r-1'));
    s = pendingExportsReducer(s, recoveryStarted('r-2'));
    expect(s.busySession).toBe('r-1');
    s = pendingExportsReducer(s, recoveryEnded());
    expect(s.busySession).toBeNull();
  });

  // Why: test stores and early reads may lack the slice.
  it('selects the empty list when the slice is missing', () => {
    expect(selectPendingExports({})).toEqual({
      entries: [],
      busySession: null,
    });
  });
});
