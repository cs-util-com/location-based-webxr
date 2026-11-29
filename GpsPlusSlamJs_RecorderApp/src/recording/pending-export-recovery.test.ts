import { configureStore } from '@reduxjs/toolkit';
import { describe, expect, it, vi } from 'vitest';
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
    remove: vi.fn((name: string) => {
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

  // Why: the list must show what the file holds on every (re)load.
  it('refresh loads the durable list into the store', async () => {
    const { recovery, view } = setup();
    await recovery.refresh();
    expect(view().entries).toEqual([entry]);
  });

  // Why: an unreadable list must not break the setup screen.
  it('refresh survives a failed read', async () => {
    const { recovery, view, fileList } = setup();
    vi.mocked(fileList.list).mockRejectedValueOnce(new Error('no opfs'));
    await expect(recovery.refresh()).resolves.toBeUndefined();
    expect(view().entries).toEqual([]);
  });

  // Why (async-ui success path): the row is busy while the zip builds, then
  // waits as ready (a share sheet needs a fresh tap, which a long packaging
  // outlasts); the second tap shares it, and once it left the page the row
  // is gone (the durable final state).
  it('packages on the first tap, shares on the second, removes once delivered', async () => {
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
    expect(view().entries).toEqual([]);
    expect(view().readySession).toBeNull();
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
      exportZip: vi.fn(() => Promise.reject(new Error('Session not found'))),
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
