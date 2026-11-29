import { describe, expect, it } from 'vitest';
import {
  pendingExportsLoaded,
  pendingExportsReducer,
  recoveryEnded,
  recoveryProgressed,
  recoveryReady,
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

  // Why: a packaged row waits for a fresh tap on Share. Only the busy row
  // can become ready, only one row is ready at a time (one kept Blob), and
  // a row that left the list is not ready any more.
  it('marks one packaged row ready until another row starts or it leaves the list', () => {
    let s = pendingExportsReducer(init(), pendingExportsLoaded([a, b]));
    s = pendingExportsReducer(s, recoveryReady('r-1'));
    expect(s.readySession).toBeNull();
    s = pendingExportsReducer(s, recoveryStarted('r-1'));
    s = pendingExportsReducer(s, recoveryReady('r-1'));
    s = pendingExportsReducer(s, recoveryEnded());
    expect(s.readySession).toBe('r-1');
    s = pendingExportsReducer(s, recoveryStarted('r-1'));
    expect(s.readySession).toBe('r-1');
    s = pendingExportsReducer(s, recoveryEnded());
    s = pendingExportsReducer(s, recoveryStarted('r-2'));
    expect(s.readySession).toBeNull();
    s = pendingExportsReducer(s, recoveryReady('r-2'));
    s = pendingExportsReducer(s, recoveryEnded());
    s = pendingExportsReducer(s, pendingExportsLoaded([a]));
    expect(s.readySession).toBeNull();
  });

  // Why: test stores and early reads may lack the slice.
  // Why: a whole stored recording can take minutes to package; the busy row
  // shows how far it is, and a late or malformed report must not show a
  // wrong or backwards count, nor one on a row that is not packaging.
  it('tracks the packaging progress of the busy row only', () => {
    const p = (filesDone: number, filesTotal: number) =>
      recoveryProgressed({ filesDone, filesTotal });
    let s = pendingExportsReducer(init(), pendingExportsLoaded([a, b]));
    s = pendingExportsReducer(s, p(1, 3));
    expect(s.progress).toBeNull();
    s = pendingExportsReducer(s, recoveryStarted('r-1'));
    expect(s.progress).toBeNull();
    s = pendingExportsReducer(s, p(2, 3));
    expect(s.progress).toEqual({ filesDone: 2, filesTotal: 3 });
    for (const bad of [
      p(1, 3),
      p(4, 3),
      p(-1, 3),
      p(2.5, 3),
      p(Number.NaN, 3),
    ]) {
      expect(pendingExportsReducer(s, bad)).toBe(s);
    }
    s = pendingExportsReducer(s, recoveryEnded());
    expect(s.progress).toBeNull();
    s = pendingExportsReducer(s, recoveryStarted('r-2'));
    expect(s.progress).toBeNull();
  });

  it('selects the empty list when the slice is missing', () => {
    expect(selectPendingExports({})).toEqual({
      entries: [],
      busySession: null,
      readySession: null,
      progress: null,
    });
  });
});
