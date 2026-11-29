import { configureStore } from '@reduxjs/toolkit';
import { describe, expect, it, vi } from 'vitest';
import type { ZipExportProgress } from 'gps-plus-slam-app-framework/storage/zip-export';
import {
  packagingStarted,
  selectSessionExport,
  sessionExportReducer,
} from '../state/session-export-slice';
import { runPackagingJob, type PackagingJobDeps } from './packaging-job';

function setup(overrides: Partial<PackagingJobDeps> = {}) {
  const store = configureStore({
    reducer: { sessionExport: sessionExportReducer },
  });
  const kept = new Map<string, Blob>();
  const deps: PackagingJobDeps = {
    dispatch: store.dispatch,
    getState: store.getState,
    sessionName: 'rec-1',
    zipFilename: 'rec-1.zip',
    build: vi.fn(() =>
      Promise.resolve({ blob: new Blob(['zip!']), fileCount: 3 })
    ),
    keepBlob: (name, blob) => kept.set(name, blob),
    takeQrAnchors: () => [],
    onReady: vi.fn(),
    onFailed: vi.fn(),
    ...overrides,
  };
  const view = () => selectSessionExport(store.getState());
  return { store, deps, kept, view };
}

describe('runPackagingJob', () => {
  // Why: the reducer refuses a start over a running or ready job; building
  // anyway would report another job's outcome and run its onReady.
  it('does not build or call onReady when the start was refused', async () => {
    const { deps, store, view } = setup();
    store.dispatch(
      packagingStarted({ sessionName: 'rec-0', zipFilename: 'rec-0.zip' })
    );

    const ok = await runPackagingJob(deps);

    expect(ok).toBe(false);
    expect(deps.build).not.toHaveBeenCalled();
    expect(deps.onReady).not.toHaveBeenCalled();
    expect(deps.onFailed).not.toHaveBeenCalled();
    expect(view().sessionName).toBe('rec-0');
  });

  // Why: the success path is the durable final state - the zip is kept for
  // Share, the store says ready with real stats, and onReady (which lifts
  // the leave-page warning) runs only now, never before the zip exists.
  it('keeps the blob, records ready with its stats, then calls onReady', async () => {
    const anchors = [{ text: 't', id: 'a', written: true, detail: 'ok' }];
    const { deps, kept, view } = setup({
      takeQrAnchors: () => anchors as never,
    });

    const ok = await runPackagingJob(deps);

    expect(ok).toBe(true);
    expect(kept.get('rec-1')?.size).toBe(4);
    expect(view().packaging).toBe('ready');
    expect(view().zipSizeBytes).toBe(4);
    expect(view().zipFileCount).toBe(3);
    expect(view().qrAnchors).toEqual(anchors);
    expect(deps.onReady).toHaveBeenCalledTimes(1);
    expect(deps.onFailed).not.toHaveBeenCalled();
  });

  // Why: the failure path must be visible and leave the warning in place:
  // failed in the store with the reason, onFailed told, onReady never.
  it('records failed with the reason and never calls onReady', async () => {
    const { deps, kept, view } = setup({
      build: () => Promise.reject(new Error('quota exceeded')),
    });

    const ok = await runPackagingJob(deps);

    expect(ok).toBe(false);
    expect(view().packaging).toBe('failed');
    expect(view().error).toBe('quota exceeded');
    expect(deps.onFailed).toHaveBeenCalledWith('quota exceeded');
    expect(deps.onReady).not.toHaveBeenCalled();
    expect(kept.size).toBe(0);
  });

  // Why: a build that "succeeds" without a zip must not show as ready - the
  // user would tap Share on nothing.
  it('treats a result without a blob as a failure', async () => {
    const { deps, view } = setup({
      build: () => Promise.resolve({ fileCount: 1 } as never),
    });
    expect(await runPackagingJob(deps)).toBe(false);
    expect(view().packaging).toBe('failed');
  });

  // Why: a throwing onFailed (a view bug) must not turn into an unhandled
  // rejection; the job is fire-and-forget at its call site.
  it('never rejects, even when a callback throws', async () => {
    const { deps } = setup({
      build: () => Promise.reject(new Error('x')),
      onFailed: () => {
        throw new Error('toast broke');
      },
    });
    await expect(runPackagingJob(deps)).resolves.toBe(false);
  });

  // Why: thousands of files report progress; one dispatch per file would
  // re-render the summary thousands of times. Reports are throttled, but the
  // last file always lands, so the label reaches "N / N".
  it('throttles progress but always reports the last file', async () => {
    let t = 0;
    const seen: number[] = [];
    const { deps, store, view } = setup({
      now: () => t,
      progressIntervalMs: 100,
      build: (onProgress) => {
        for (let i = 1; i <= 10; i++) {
          t += 30;
          onProgress({ filesDone: i, filesTotal: 10, bytesDone: i });
        }
        return Promise.resolve({ blob: new Blob(['z']), fileCount: 10 });
      },
    });
    store.subscribe(() => seen.push(view().filesDone));

    await runPackagingJob(deps);

    const progressed = [...new Set(seen.filter((n) => n > 0))];
    expect(progressed.at(-1)).toBe(10);
    expect(progressed.length).toBeLessThan(10);
  });

  // Why: a retry after a failure goes through the same job; it must start
  // from a clean count and end ready.
  it('runs again after a failure (retry)', async () => {
    const build = vi
      .fn<(p: (x: ZipExportProgress) => void) => Promise<never>>()
      .mockRejectedValueOnce(new Error('first'))
      .mockResolvedValueOnce({ blob: new Blob(['a']), fileCount: 1 } as never);
    const { deps, view } = setup({ build });

    expect(await runPackagingJob(deps)).toBe(false);
    expect(await runPackagingJob(deps)).toBe(true);
    expect(view().packaging).toBe('ready');
  });
});
