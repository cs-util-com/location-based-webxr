import { describe, expect, it } from 'vitest';
import {
  pendingExportsLoaded,
  pendingExportsReducer,
  recoveryEnded,
  recoveryProgressed,
  recoveryReady,
  recoveryStarted,
  selectPendingExports,
  unfinishedLoadFailed,
  unlistedRecordingsFound,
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
    s = pendingExportsReducer(s, recoveryEnded('r-1'));
    expect(s.busySession).toBeNull();
  });

  // Why: the recovery outlives a store swap (Enter AR and Start stay usable
  // while a row packages), so a job that started in an earlier store can end
  // while another row is busy in the current one. Its end and its late
  // progress reports must not touch that other row: they would set it idle
  // (re-enabling every button mid-job) or show the wrong count on it.
  it('ignores the end and the progress of a session that is not the busy one', () => {
    let s = pendingExportsReducer(init(), pendingExportsLoaded([a, b]));
    s = pendingExportsReducer(s, recoveryStarted('r-2'));
    s = pendingExportsReducer(
      s,
      recoveryProgressed({ sessionName: 'r-2', filesDone: 1, filesTotal: 4 })
    );
    const before = s;
    expect(
      pendingExportsReducer(
        s,
        recoveryProgressed({ sessionName: 'r-1', filesDone: 3, filesTotal: 3 })
      )
    ).toBe(before);
    expect(pendingExportsReducer(s, recoveryEnded('r-1'))).toBe(before);
    expect(pendingExportsReducer(s, recoveryEnded(undefined as never))).toBe(
      before
    );
    s = pendingExportsReducer(s, recoveryEnded('r-2'));
    expect(s.busySession).toBeNull();
    expect(s.progress).toBeNull();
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
    s = pendingExportsReducer(s, recoveryEnded('r-1'));
    expect(s.readySession).toBe('r-1');
    s = pendingExportsReducer(s, recoveryStarted('r-1'));
    expect(s.readySession).toBe('r-1');
    s = pendingExportsReducer(s, recoveryEnded('r-1'));
    s = pendingExportsReducer(s, recoveryStarted('r-2'));
    expect(s.readySession).toBeNull();
    s = pendingExportsReducer(s, recoveryReady('r-2'));
    s = pendingExportsReducer(s, recoveryEnded('r-2'));
    s = pendingExportsReducer(s, pendingExportsLoaded([a]));
    expect(s.readySession).toBeNull();
  });

  // Why: a whole stored recording can take minutes to package; the busy row
  // shows how far it is, and a late or malformed report must not show a
  // wrong or backwards count, nor one on a row that is not packaging.
  it('tracks the packaging progress of the busy row only', () => {
    const p = (filesDone: number, filesTotal: number) =>
      recoveryProgressed({ sessionName: 'r-1', filesDone, filesTotal });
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
    s = pendingExportsReducer(s, recoveryEnded('r-1'));
    expect(s.progress).toBeNull();
    s = pendingExportsReducer(s, recoveryStarted('r-2'));
    expect(s.progress).toBeNull();
  });

  // Why: test stores and early reads may lack the slice.
  // Why: a folder without an entry is a recording too (an older version's,
  // or the flat layout's); it is kept apart from the list rows, a released
  // entry is never a row, and a busy row survives while it is known.
  it('keeps unlisted folders apart and hides released entries', () => {
    const u = { scenarioName: '', sessionName: 'old', recordedAt: null };
    let s = pendingExportsReducer(
      init(),
      pendingExportsLoaded([a, { ...b, released: true }])
    );
    expect(s.entries).toEqual([a]);
    s = pendingExportsReducer(
      s,
      unlistedRecordingsFound([u, { sessionName: 7 }] as never)
    );
    expect(s.unlisted).toEqual([u]);
    s = pendingExportsReducer(s, recoveryStarted('old'));
    expect(s.busySession).toBe('old');
    s = pendingExportsReducer(s, pendingExportsLoaded([]));
    expect(s.busySession).toBe('old');
    s = pendingExportsReducer(s, unlistedRecordingsFound([]));
    expect(s.busySession).toBeNull();
  });

  // Why this test matters: a load that failed knows nothing about the
  // unfinished recordings. Read as an empty list it would let the next
  // recording start over them; the flag lets the setup screen block and
  // retry instead, and only a full load (the folder scan) clears it.
  it('marks a failed load until a full load succeeds', () => {
    let s = pendingExportsReducer(init(), pendingExportsLoaded([a]));
    s = pendingExportsReducer(s, unfinishedLoadFailed());
    expect(s.loadFailed).toBe(true);
    expect(s.entries).toEqual([a]);
    s = pendingExportsReducer(s, pendingExportsLoaded([]));
    expect(s.loadFailed).toBe(true);
    s = pendingExportsReducer(s, unlistedRecordingsFound([]));
    expect(s.loadFailed).toBe(false);
  });

  it('selects the empty list when the slice is missing', () => {
    expect(selectPendingExports({})).toEqual({
      entries: [],
      unlisted: [],
      busySession: null,
      readySession: null,
      progress: null,
      loadFailed: false,
    });
  });
});
