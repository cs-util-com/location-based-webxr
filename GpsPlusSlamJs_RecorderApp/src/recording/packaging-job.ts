/**
 * The background half of Stop: build the recording's zip while the summary
 * is already on screen, and report each step to the store.
 *
 * Every input is injected (what to build, where the Blob goes, what to call
 * on either outcome), so the job holds no state of its own and is tested
 * against a real store without module mocks. It never rejects: its caller
 * starts it without awaiting it, and every outcome ends in the store as
 * `ready` or `failed`.
 *
 * @see packaging-job.ts.md
 */

import type { UnknownAction } from '@reduxjs/toolkit';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import type {
  ZipExportProgress,
  ZipExportResult,
} from 'gps-plus-slam-app-framework/storage/zip-export';
import type { QrAnchorOutcome } from '../qr/qr-level-zip-contributor';
import {
  packagingFailed,
  packagingProgressed,
  packagingStarted,
  packagingSucceeded,
  selectSessionExport,
  type SessionExportState,
} from '../state/session-export-slice';

const log = createLogger('PackagingJob');

/** At most one progress dispatch per this many ms (the last file always). */
const PACKAGING_PROGRESS_INTERVAL_MS = 200;

export interface PackagingJobDeps {
  readonly dispatch: (action: UnknownAction) => unknown;
  /** The store's state, to see whether the start was accepted. */
  readonly getState: () => { sessionExport?: SessionExportState };
  /** The recording's OPFS folder name; the kept Blob is tagged with it. */
  readonly sessionName: string;
  /** The name the zip is shared or saved under. */
  readonly zipFilename: string;
  /** Build the zip (and, on desktop, write it to the picked file). */
  readonly build: (
    onProgress: (progress: ZipExportProgress) => void
  ) => Promise<ZipExportResult>;
  /** Keep the finished zip, with its session, for the Share button (outside the store). */
  readonly keepBlob: (sessionName: string, blob: Blob) => void;
  /** The QR verdicts the build's contributor produced, read once on success. */
  readonly takeQrAnchors: () => readonly QrAnchorOutcome[];
  /** The zip exists: lift what guarded the unpackaged recording. */
  readonly onReady: () => void;
  /** Tell the user; the recording is still on the device. */
  readonly onFailed: (message: string) => void;
  readonly now?: () => number;
  readonly progressIntervalMs?: number;
}

function safely(label: string, fn: () => void): void {
  try {
    fn();
  } catch (err) {
    log.error(`${label} threw:`, err);
  }
}

/** Resolves true when the zip is ready, false when packaging failed. */
export async function runPackagingJob(
  deps: PackagingJobDeps
): Promise<boolean> {
  const now = deps.now ?? Date.now;
  const interval = deps.progressIntervalMs ?? PACKAGING_PROGRESS_INTERVAL_MS;
  let lastReportAt = -Infinity;

  const onProgress = (progress: ZipExportProgress): void => {
    const last = progress.filesDone >= progress.filesTotal;
    const t = now();
    if (!last && t - lastReportAt < interval) return;
    lastReportAt = t;
    deps.dispatch(
      packagingProgressed({
        filesDone: progress.filesDone,
        filesTotal: progress.filesTotal,
      })
    );
  };

  try {
    deps.dispatch(
      packagingStarted({
        sessionName: deps.sessionName,
        zipFilename: deps.zipFilename,
      })
    );
    // The reducer refuses a start over a running or ready job (or for
    // another session); building anyway would report into that job.
    const started = selectSessionExport(deps.getState());
    if (
      started.packaging !== 'packaging' ||
      started.sessionName !== deps.sessionName
    ) {
      log.warn(`Packaging ${deps.sessionName} was not started; not building`);
      return false;
    }
    const result = await deps.build(onProgress);
    if (!(result?.blob instanceof Blob)) {
      throw new Error('Packaging produced no zip');
    }
    deps.keepBlob(deps.sessionName, result.blob);
    deps.dispatch(
      packagingSucceeded({
        zipSizeBytes: result.blob.size,
        zipFileCount: result.fileCount,
        qrAnchors: deps.takeQrAnchors(),
      })
    );
    log.info(`Zip ready: ${result.blob.size} bytes, ${result.fileCount} files`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log.error('Packaging the recording failed:', err);
    safely('packagingFailed dispatch', () =>
      deps.dispatch(packagingFailed({ error: message }))
    );
    safely('onFailed', () => deps.onFailed(message));
    return false;
  }
  safely('onReady', deps.onReady);
  return true;
}
