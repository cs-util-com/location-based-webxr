import { configureStore } from '@reduxjs/toolkit';
import { describe, expect, it, vi } from 'vitest';
import {
  LogLevel,
  subscribeToLogs,
} from 'gps-plus-slam-app-framework/utils/logger';
import type {
  ZipExportProgress,
  ZipExportResult,
} from 'gps-plus-slam-app-framework/storage/zip-export';
import {
  pendingExportsLoaded,
  pendingExportsReducer,
  selectPendingExports,
} from '../state/pending-exports-slice';
import type {
  PendingExport,
  PendingExportStore,
} from '../storage/pending-exports';
import {
  createPendingExportRecovery,
  type PendingExportRecoveryDeps,
} from './pending-export-recovery';

const entry: PendingExport = {
  sessionName: 'recording-7',
  scenarioName: 'Park',
  recordedAt: 7,
};

function setup(overrides: Partial<PendingExportRecoveryDeps> = {}) {
  const store = configureStore({
    reducer: { pendingExports: pendingExportsReducer },
  });
  let list: PendingExport[] = [entry];
  const fileList: PendingExportStore = {
    list: vi.fn(() => Promise.resolve(list)),
    add: vi.fn(),
    markReleased: vi.fn(),
    remove: vi.fn(({ sessionName: name }: { sessionName: string }) => {
      list = list.filter((e) => e.sessionName !== name);
      return Promise.resolve(list);
    }),
  };
  const deps: PendingExportRecoveryDeps = {
    list: fileList,
    getStore: () => store,
    exportZip: vi.fn(() =>
      Promise.resolve({ blob: new Blob(['zip']), fileCount: 3 })
    ),
    share: vi.fn(() => Promise.resolve(true)),
    confirm: vi.fn(() => Promise.resolve(true)),
    showError: vi.fn(),
    ...overrides,
  };
  const recovery = createPendingExportRecovery(deps);
  const view = () => selectPendingExports(store.getState());
  return { store, deps, fileList, recovery, view };
}

describe('createPendingExportRecovery', () => {
  // Why (async-ui in-progress): the zip build reports its progress into the
  // store, so the row counts files instead of a frozen label; the count is
  // gone once the job ends.
  it('reports the packaging progress of the row into the store', async () => {
    let report!: (p: ZipExportProgress) => void;
    let release!: () => void;
    const { recovery, view } = setup({
      exportZip: vi.fn(
        (
          _scenario: string,
          _session: string,
          options?: { onProgress?: (p: ZipExportProgress) => void }
        ) =>
          new Promise<ZipExportResult>((resolve) => {
            report = (p) => options?.onProgress?.(p);
            release = () => resolve({ blob: new Blob(['zip']), fileCount: 3 });
          })
      ),
    });
    await recovery.refresh();
    const done = recovery.packageOrShare('recording-7');
    report({ filesDone: 1, filesTotal: 3, bytesDone: 10 });
    expect(view().progress).toEqual({ filesDone: 1, filesTotal: 3 });
    release();
    await done;
    expect(view().progress).toBeNull();
  });

  // Why: a stored recording reports once per file, and every dispatch
  // rebuilds the rows (destroying the focused busy button); the reports are
  // throttled like the summary's, and the last file always shows.
  it('throttles the progress reports but always passes the last file', async () => {
    let report!: (p: ZipExportProgress) => void;
    let release!: () => void;
    let t = 0;
    const { recovery, view, store } = setup({
      now: () => t,
      progressIntervalMs: 100,
      exportZip: vi.fn(
        (
          _scenario: string,
          _session: string,
          options?: { onProgress?: (p: ZipExportProgress) => void }
        ) =>
          new Promise<ZipExportResult>((resolve) => {
            report = (p) => options?.onProgress?.(p);
            release = () => resolve({ blob: new Blob(['zip']), fileCount: 5 });
          })
      ),
    });
    const dispatched = vi.spyOn(store, 'dispatch');
    await recovery.refresh();
    const done = recovery.packageOrShare('recording-7');
    for (let i = 1; i <= 4; i++) {
      t += 10;
      report({ filesDone: i, filesTotal: 5, bytesDone: i });
    }
    expect(view().progress).toEqual({ filesDone: 1, filesTotal: 5 });
    t += 10;
    report({ filesDone: 5, filesTotal: 5, bytesDone: 5 });
    expect(view().progress).toEqual({ filesDone: 5, filesTotal: 5 });
    const progressDispatches = dispatched.mock.calls.filter(
      ([a]) =>
        (a as { type: string }).type === 'pendingExports/recoveryProgressed'
    );
    expect(progressDispatches).toHaveLength(2);
    release();
    await done;
  });

  // Why: the store is swapped per recording, and the setup screen's Enter AR
  // and Start stay usable while a row packages. A job from an earlier store
  // that finishes while another row packages in the current one must not
  // show its count on that row, nor set it idle mid-job.
  it('keeps a late job from an earlier store off the busy row of the current one', async () => {
    const other: PendingExport = { ...entry, sessionName: 'recording-8' };
    const jobs: {
      report: (p: ZipExportProgress) => void;
      release: () => void;
    }[] = [];
    let current = configureStore({
      reducer: { pendingExports: pendingExportsReducer },
    });
    const { recovery } = setup({
      getStore: () => current,
      exportZip: vi.fn(
        (
          _scenario: string,
          _session: string,
          options?: { onProgress?: (p: ZipExportProgress) => void }
        ) =>
          new Promise<ZipExportResult>((resolve) => {
            jobs.push({
              report: (p) => options?.onProgress?.(p),
              release: () => resolve({ blob: new Blob(['z']), fileCount: 3 }),
            });
          })
      ),
    });
    current.dispatch(pendingExportsLoaded([entry, other]));
    const first = recovery.packageOrShare('recording-7');
    current = configureStore({
      reducer: { pendingExports: pendingExportsReducer },
    });
    current.dispatch(pendingExportsLoaded([entry, other]));
    const second = recovery.packageOrShare('recording-8');
    const view = () => selectPendingExports(current.getState());
    expect(view().busySession).toBe('recording-8');
    jobs[0]!.report({ filesDone: 3, filesTotal: 3, bytesDone: 3 });
    expect(view().progress).toBeNull();
    jobs[0]!.release();
    await first;
    expect(view().busySession).toBe('recording-8');
    jobs[1]!.release();
    await second;
    expect(view().busySession).toBeNull();
  });

  /** Two stores, swapped mid-job, and every export held until released. */
  function swappedStores(overrides: Partial<PendingExportRecoveryDeps> = {}) {
    const jobs: {
      report: (p: ZipExportProgress) => void;
      release: () => void;
    }[] = [];
    const fresh = () =>
      configureStore({ reducer: { pendingExports: pendingExportsReducer } });
    let current = fresh();
    const share = vi.fn((_blob: Blob, _name: string) => Promise.resolve(true));
    const exportZip = vi.fn(
      (
        _scenario: string,
        session: string,
        options?: { onProgress?: (p: ZipExportProgress) => void }
      ) =>
        new Promise<ZipExportResult>((resolve) => {
          jobs.push({
            report: (p) => options?.onProgress?.(p),
            release: () =>
              resolve({ blob: new Blob([`zip of ${session}`]), fileCount: 3 }),
          });
        })
    );
    let onFile: PendingExport[] = [
      entry,
      { ...entry, sessionName: 'recording-8' },
    ];
    const list: PendingExportStore = {
      list: vi.fn(() => Promise.resolve(onFile)),
      add: vi.fn(),
      markReleased: vi.fn(),
      remove: vi.fn(({ sessionName: name }: { sessionName: string }) => {
        onFile = onFile.filter((e) => e.sessionName !== name);
        return Promise.resolve(onFile);
      }),
    };
    const { recovery } = setup({
      getStore: () => current,
      exportZip,
      share,
      list,
      ...overrides,
    });
    const swap = (entries: PendingExport[]) => {
      current = fresh();
      current.dispatch(pendingExportsLoaded(entries));
    };
    const view = () => selectPendingExports(current.getState());
    return { jobs, recovery, swap, view, share, exportZip };
  }

  // Why: a job from an earlier store that finishes after the current
  // store's job must not overwrite the current row's kept zip; otherwise
  // the ready row's Share tap finds a zip of another recording, drops it
  // and silently packages again.
  it('keeps the current row shareable when a job from an earlier store finishes later', async () => {
    const other: PendingExport = { ...entry, sessionName: 'recording-8' };
    const { jobs, recovery, swap, view, share, exportZip } = swappedStores();
    swap([entry, other]);
    const first = recovery.packageOrShare('recording-7');
    swap([entry, other]);
    const second = recovery.packageOrShare('recording-8');
    jobs[1]!.release();
    await second;
    jobs[0]!.release();
    await first;
    expect(view().readySession).toBe('recording-8');
    // The export starts synchronously, so a re-package shows here at once.
    const third = recovery.packageOrShare('recording-8');
    expect(exportZip).toHaveBeenCalledTimes(2);
    await third;
    expect(share).toHaveBeenCalledTimes(1);
    expect(share.mock.calls[0]![1]).toBe('recording-8.zip');
    expect(await share.mock.calls[0]![0].text()).toBe('zip of recording-8');
  });

  // Why: the same overwrite from the share side. A share sheet still open
  // from an earlier store must, when it delivers, drop only its own zip,
  // not the zip a newer store's row packaged meanwhile.
  it('keeps the current row shareable when a share from an earlier store delivers later', async () => {
    const other: PendingExport = { ...entry, sessionName: 'recording-8' };
    const { jobs, recovery, swap, view, share, exportZip } = swappedStores();
    let deliver!: (ok: boolean) => void;
    share.mockImplementationOnce(
      () => new Promise<boolean>((resolve) => (deliver = resolve))
    );
    swap([entry, other]);
    const packaged = recovery.packageOrShare('recording-7');
    jobs[0]!.release();
    await packaged;
    const sharing = recovery.packageOrShare('recording-7');
    swap([entry, other]);
    const second = recovery.packageOrShare('recording-8');
    jobs[1]!.release();
    await second;
    deliver(true);
    await sharing;
    expect(view().readySession).toBe('recording-8');
    const third = recovery.packageOrShare('recording-8');
    expect(exportZip).toHaveBeenCalledTimes(2);
    await third;
    expect(share.mock.calls[1]![1]).toBe('recording-8.zip');
  });

  // Why: the slice matches a job only by its session name, so a job that
  // dispatches into whichever store is current would drive the current
  // store's job for the SAME recording: its count, and its end, which
  // would idle the row mid-build and allow a second concurrent build.
  it('keeps a job for the same recording from an earlier store off the current one', async () => {
    const { jobs, recovery, swap, view } = swappedStores();
    swap([entry]);
    const first = recovery.packageOrShare('recording-7');
    swap([entry]);
    const second = recovery.packageOrShare('recording-7');
    expect(view().busySession).toBe('recording-7');
    jobs[1]!.report({ filesDone: 1, filesTotal: 9, bytesDone: 1 });
    jobs[0]!.report({ filesDone: 3, filesTotal: 3, bytesDone: 3 });
    expect(view().progress).toEqual({ filesDone: 1, filesTotal: 9 });
    jobs[0]!.release();
    await first;
    expect(view().busySession).toBe('recording-7');
    expect(view().readySession).toBeNull();
    jobs[1]!.release();
    await second;
    expect(view().busySession).toBeNull();
    expect(view().readySession).toBe('recording-7');
  });

  // Why: a dismiss confirm still open from an earlier store must, when it
  // closes, end only its own store's claim. The current store may be
  // packaging the same recording; idling that row mid-build would let a
  // second build start on top of it.
  it('keeps a dismiss from an earlier store off the same row of the current one', async () => {
    let answer!: (ok: boolean) => void;
    const confirm = vi.fn(
      () => new Promise<boolean>((resolve) => (answer = resolve))
    );
    const { jobs, recovery, swap, view } = swappedStores({ confirm });
    swap([entry]);
    const dismissing = recovery.dismiss('recording-7');
    swap([entry]);
    const packaging = recovery.packageOrShare('recording-7');
    expect(view().busySession).toBe('recording-7');
    answer(false);
    await dismissing;
    expect(view().busySession).toBe('recording-7');
    jobs[0]!.release();
    await packaging;
    expect(view().busySession).toBeNull();
    expect(view().readySession).toBe('recording-7');
  });

  // Why: a share from an earlier store can take a row off the current list
  // while the current store packages that same row, which frees the store
  // for another row. The older build finishing last must not replace the
  // newer row's kept zip (its Share would package again), and the dropped
  // zip leaves a log line so a row that went idle can be explained.
  it('drops a zip whose row left the list while it was built', async () => {
    const other: PendingExport = { ...entry, sessionName: 'recording-8' };
    const { jobs, recovery, swap, view, share, exportZip } = swappedStores();
    const infos: string[] = [];
    const off = subscribeToLogs((e) => {
      if (e.level === LogLevel.INFO && e.tag === 'PendingExportRecovery') {
        infos.push(e.message);
      }
    });
    try {
      let deliver!: (ok: boolean) => void;
      share.mockImplementationOnce(
        () => new Promise<boolean>((resolve) => (deliver = resolve))
      );
      swap([entry, other]);
      const packaged = recovery.packageOrShare('recording-7');
      jobs[0]!.release();
      await packaged;
      const sharing = recovery.packageOrShare('recording-7');
      swap([entry, other]);
      const rebuilding = recovery.packageOrShare('recording-7');
      deliver(true);
      await sharing;
      // The row leaves the list (a completion elsewhere): the rebuild of
      // the store before is dropped.
      swap([other]);
      expect(view().busySession).toBeNull();
      const third = recovery.packageOrShare('recording-8');
      jobs[2]!.release();
      await third;
      jobs[1]!.release();
      await rebuilding;
      expect(view().readySession).toBe('recording-8');
      const fourth = recovery.packageOrShare('recording-8');
      expect(exportZip).toHaveBeenCalledTimes(3);
      await fourth;
      expect(share.mock.calls[1]![1]).toBe('recording-8.zip');
      expect(infos.some((m) => m.includes('recording-7'))).toBe(true);
    } finally {
      off();
    }
  });

  // Why: a zip built for a store that was swapped away is dropped; the drop
  // is logged, so "my row went idle" in a user report can be explained.
  it('logs the zip it drops because its store was swapped away', async () => {
    const { jobs, recovery, swap } = swappedStores();
    const infos: string[] = [];
    const off = subscribeToLogs((e) => {
      if (e.level === LogLevel.INFO && e.tag === 'PendingExportRecovery') {
        infos.push(e.message);
      }
    });
    try {
      swap([entry]);
      const first = recovery.packageOrShare('recording-7');
      swap([entry]);
      jobs[0]!.release();
      await first;
      expect(infos).toHaveLength(1);
      expect(infos[0]).toContain('recording-7');
      expect(infos[0]).toContain('swapped');
    } finally {
      off();
    }
  });

  /** A file list whose removals wait until `release` is called. */
  function heldRemovals(entries: PendingExport[]) {
    let onFile = entries;
    const pending: (() => void)[] = [];
    const list: PendingExportStore = {
      list: vi.fn(() => Promise.resolve(onFile)),
      add: vi.fn(),
      markReleased: vi.fn(),
      remove: vi.fn(
        ({ sessionName: name }: { sessionName: string }) =>
          new Promise<PendingExport[]>((resolve) => {
            pending.push(() => {
              onFile = onFile.filter((e) => e.sessionName !== name);
              resolve(onFile);
            });
          })
      ),
    };
    return { list, release: () => pending.shift()!() };
  }

  // Why: the reload after a confirmed dismiss belongs to the list on
  // screen: it must reach the store that is current when the removal
  // returns, not the store of the tap.
  it('reloads the current store when it was swapped during the removal of a dismiss', async () => {
    const other: PendingExport = { ...entry, sessionName: 'recording-8' };
    const held = heldRemovals([entry, other]);
    const { recovery, swap, view } = swappedStores({ list: held.list });
    swap([entry, other]);
    const dismissing = recovery.dismiss('recording-7');
    await vi.waitFor(() => expect(held.list.remove).toHaveBeenCalled());
    swap([entry, other]);
    held.release();
    await dismissing;
    expect(view().entries).toEqual([other]);
  });

  /** A packaging that fails when `fail` is called, and the errors logged. */
  function failingBuild() {
    let fail!: (err: Error) => void;
    const exportZip = vi.fn(
      () => new Promise<ZipExportResult>((_resolve, reject) => (fail = reject))
    );
    const errors: string[] = [];
    const off = subscribeToLogs((e) => {
      if (e.level === LogLevel.ERROR && e.tag === 'PendingExportRecovery') {
        errors.push(e.message);
      }
    });
    return { exportZip, errors, off, fail: (m: string) => fail(new Error(m)) };
  }

  // Why: the error toast is app-global, so a failed build of a row that is
  // no longer on screen (its store swapped away) would name a recording the
  // user cannot see; the failure is only logged then.
  it('logs but does not show a failed build whose store was swapped away', async () => {
    const build = failingBuild();
    const showError = vi.fn();
    try {
      const { recovery, swap } = swappedStores({
        exportZip: build.exportZip,
        showError,
      });
      swap([entry]);
      const job = recovery.packageOrShare('recording-7');
      swap([entry]);
      build.fail('disk gone');
      await job;
      expect(showError).not.toHaveBeenCalled();
      // The log says why the user was not told, so a silent row can be
      // explained from the logs alone.
      expect(
        build.errors.some(
          (m) => m.includes('recording-7') && m.includes('swapped')
        )
      ).toBe(true);
    } finally {
      build.off();
    }
  });

  // Why: the same for a row that left its store's list while it built (a
  // share of an earlier store delivered it): no toast for a row not shown.
  it('logs but does not show a failed build whose row left the list', async () => {
    const build = failingBuild();
    try {
      const { recovery, store, deps } = setup({ exportZip: build.exportZip });
      store.dispatch(pendingExportsLoaded([entry]));
      const job = recovery.packageOrShare('recording-7');
      store.dispatch(pendingExportsLoaded([]));
      build.fail('disk gone');
      await job;
      expect(deps.showError).not.toHaveBeenCalled();
      // The log names the reason the toast was suppressed.
      expect(
        build.errors.some(
          (m) => m.includes('recording-7') && m.includes('left the list')
        )
      ).toBe(true);
    } finally {
      build.off();
    }
  });

  // Why: the counterpart: a failed build of the row still on screen is
  // both shown and logged.
  it('shows and logs a failed build of the row still on screen', async () => {
    const build = failingBuild();
    try {
      const { recovery, store, deps } = setup({ exportZip: build.exportZip });
      store.dispatch(pendingExportsLoaded([entry]));
      const job = recovery.packageOrShare('recording-7');
      build.fail('disk gone');
      await job;
      expect(deps.showError).toHaveBeenCalledWith(
        expect.stringContaining('disk gone')
      );
      expect(build.errors.some((m) => m.includes('recording-7'))).toBe(true);
    } finally {
      build.off();
    }
  });

  // Why: the list must show what the file holds on every (re)load.
  it('refresh loads the durable list into the store', async () => {
    const { recovery, view } = setup();
    await recovery.refresh();
    expect(view().entries).toEqual([entry]);
  });

  // Why: an unreadable list must not break the setup screen.
  // Why: the setup screen's list is the repaired one: the load-time repair
  // runs before the rows show, and folders without an entry are found.
  it('refresh loads the repaired list and the unlisted folders', async () => {
    const unlisted = [
      { scenarioName: '', sessionName: 'old', recordedAt: null },
    ];
    const loadUnfinished = vi.fn(() =>
      Promise.resolve({ entries: [entry], unlisted })
    );
    const { recovery, view, fileList } = setup({ loadUnfinished });
    await recovery.refresh();
    expect(view().entries).toEqual([entry]);
    expect(view().unlisted).toEqual(unlisted);
    expect(fileList.list).not.toHaveBeenCalled();
  });

  it('refresh survives a failed read', async () => {
    const { recovery, view, fileList } = setup();
    vi.mocked(fileList.list).mockRejectedValueOnce(new Error('no opfs'));
    await expect(recovery.refresh()).resolves.toBeUndefined();
    expect(view().entries).toEqual([]);
  });

  // Why this test matters: a failed load must not read as "nothing
  // unfinished"; the store says it failed, so the setup screen can block
  // the next recording and offer a retry, and a later load clears it.
  it('marks a failed load in the store, and a later load clears it', async () => {
    const loadUnfinished = vi
      .fn()
      .mockRejectedValueOnce(new Error('no opfs'))
      .mockResolvedValue({ entries: [entry], unlisted: [] });
    const { recovery, view } = setup({ loadUnfinished });
    await recovery.refresh();
    expect(view().loadFailed).toBe(true);
    await recovery.refresh();
    expect(view().loadFailed).toBe(false);
    expect(view().entries).toEqual([entry]);
  });

  // Why (async-ui success path): the row is busy while the zip builds, then
  // waits as ready (a share sheet needs a fresh tap, which a long packaging
  // outlasts); the second tap shares it, and once it left the page the row
  // stays (only a verified write or a confirmed loss releases it).
  it('packages on the first tap, shares on the second, keeps the row once delivered', async () => {
    let release!: () => void;
    const { recovery, view, deps, store } = setup({
      exportZip: vi.fn(
        () =>
          new Promise<ZipExportResult>((resolve) => {
            release = () => resolve({ blob: new Blob(['zip']), fileCount: 3 });
          })
      ),
    });
    store.dispatch(pendingExportsLoaded([entry]));
    const run = recovery.packageOrShare('recording-7');
    expect(view().busySession).toBe('recording-7');
    release();
    await run;
    expect(deps.exportZip).toHaveBeenCalledWith('Park', 'recording-7', {
      onProgress: expect.any(Function),
    });
    expect(deps.share).not.toHaveBeenCalled();
    expect(view().readySession).toBe('recording-7');
    expect(view().busySession).toBeNull();

    await recovery.packageOrShare('recording-7');
    expect(deps.exportZip).toHaveBeenCalledTimes(1);
    expect(deps.share).toHaveBeenCalledWith(
      expect.any(Blob),
      'recording-7.zip'
    );
    // A share proves nothing about the zip that arrived: the row and the
    // folder stay until a verified write or a confirmed loss.
    expect(view().entries).toEqual([entry]);
    expect(view().readySession).toBe('recording-7');
    expect(deps.list.remove).not.toHaveBeenCalled();
  });

  // Why: a cancelled share sheet must keep the recording on the list, still
  // ready, or it would become unreachable again.
  it('keeps the row ready when the share was not delivered', async () => {
    const { recovery, view, store, fileList, deps } = setup({
      share: vi.fn(() => Promise.resolve(false)),
    });
    store.dispatch(pendingExportsLoaded([entry]));
    await recovery.packageOrShare('recording-7');
    await recovery.packageOrShare('recording-7');
    expect(deps.share).toHaveBeenCalledTimes(1);
    expect(fileList.remove).not.toHaveBeenCalled();
    expect(view().entries).toEqual([entry]);
    expect(view().readySession).toBe('recording-7');
  });

  // Why: only one packaged zip is kept; working on another row drops it, so
  // the first row packages again instead of sharing a dropped Blob.
  it('drops the kept zip when another row starts', async () => {
    const other = { ...entry, sessionName: 'recording-8' };
    const { recovery, view, store, deps } = setup();
    store.dispatch(pendingExportsLoaded([entry, other]));
    await recovery.packageOrShare('recording-7');
    await recovery.packageOrShare('recording-8');
    expect(view().readySession).toBe('recording-8');
    await recovery.packageOrShare('recording-7');
    expect(deps.exportZip).toHaveBeenCalledTimes(3);
    expect(deps.share).not.toHaveBeenCalled();
  });

  // Why: when the recording's folder is gone, "still stored on this
  // device" would be false; the text says the files are gone and points to
  // the way out.
  it('says the files are gone when the folder no longer exists', async () => {
    const gone = Object.assign(new Error('Session "x" not found'), {
      name: 'RecordingNotFoundError',
    });
    const { recovery, store, deps } = setup({
      exportZip: vi.fn(() => Promise.reject(gone)),
    });
    store.dispatch(pendingExportsLoaded([entry]));
    await recovery.packageOrShare('recording-7');
    const text = vi.mocked(deps.showError).mock.calls[0]![0];
    expect(text).toContain('no longer on this device');
    expect(text).toContain('Remove from list');
    expect(text).not.toContain('still stored');
  });

  // Why (async-ui failure path): a failed packaging is shown, the row stays
  // and is usable again.
  it('shows a failed packaging and reverts the row', async () => {
    const { recovery, view, store, deps } = setup({
      exportZip: vi.fn(
        (
          _scenario: string,
          _session: string,
          options?: { onProgress?: (p: ZipExportProgress) => void }
        ) => {
          // A count already shown must not outlive the failed job.
          options?.onProgress?.({ filesDone: 1, filesTotal: 3, bytesDone: 1 });
          return Promise.reject(new Error('Session not found'));
        }
      ),
    });
    store.dispatch(pendingExportsLoaded([entry]));
    await recovery.packageOrShare('recording-7');
    expect(deps.showError).toHaveBeenCalledWith(
      expect.stringContaining('Session not found')
    );
    expect(deps.showError).toHaveBeenCalledWith(
      expect.stringContaining('still stored on this device')
    );
    expect(view().readySession).toBeNull();
    expect(view().entries).toEqual([entry]);
    expect(view().busySession).toBeNull();
    expect(view().progress).toBeNull();
  });

  // Why: a second tap while one row is busy must not start a second job.
  it('ignores a tap while another recovery runs', async () => {
    let release!: () => void;
    const { recovery, store, deps } = setup({
      exportZip: vi.fn(
        () =>
          new Promise<ZipExportResult>((resolve) => {
            release = () => resolve({ blob: new Blob(['z']), fileCount: 1 });
          })
      ),
    });
    store.dispatch(pendingExportsLoaded([entry]));
    const first = recovery.packageOrShare('recording-7');
    await recovery.packageOrShare('recording-7');
    await recovery.dismiss('recording-7');
    release();
    await first;
    expect(deps.exportZip).toHaveBeenCalledTimes(1);
    expect(deps.confirm).not.toHaveBeenCalled();
  });

  // Why: dropping a row makes the recording unreachable from the app, so it
  // needs a confirmation; cancelling keeps it.
  it('dismisses only after confirmation', async () => {
    const confirm = vi
      .fn()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    const { recovery, view, store } = setup({ confirm });
    store.dispatch(pendingExportsLoaded([entry]));
    await recovery.dismiss('recording-7');
    expect(view().entries).toEqual([entry]);
    await recovery.dismiss('recording-7');
    expect(view().entries).toEqual([]);
    expect(view().busySession).toBeNull();
  });

  // Why: a failed removal is shown and the row stays.
  it('shows a failed dismissal and keeps the row', async () => {
    const { recovery, view, store, deps, fileList } = setup();
    vi.mocked(fileList.remove).mockRejectedValueOnce(new Error('disk full'));
    store.dispatch(pendingExportsLoaded([entry]));
    await recovery.dismiss('recording-7');
    expect(deps.showError).toHaveBeenCalled();
    expect(view().entries).toEqual([entry]);
    expect(view().busySession).toBeNull();
  });
});
