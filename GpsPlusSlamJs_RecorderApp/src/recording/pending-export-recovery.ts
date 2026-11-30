/**
 * The setup screen's recovery for recordings whose zip never left the
 * device: load the durable list into the store, package one, share it on a
 * second tap (a share sheet needs a fresh tap, and packaging takes longer
 * than the browser waits), or drop it from the list on confirmation. The list itself is
 * `storage/pending-exports.ts`; the view is `ui/pending-exports-view.ts`.
 * See pending-export-recovery.ts.md.
 */

import type {
  ZipExportProgress,
  ZipExportResult,
} from 'gps-plus-slam-app-framework/storage/zip-export';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import type { PendingExportStore } from '../storage/pending-exports';
import type { UnfinishedRecordings } from './unfinished-recordings';
import { throttleProgress } from './progress-throttle';
import {
  pendingExportsLoaded,
  unlistedRecordingsFound,
  unfinishedLoadFailed,
  recoveryEnded,
  recoveryProgressed,
  recoveryReady,
  recoveryStarted,
  selectPendingExports,
  type PendingExportsState,
} from '../state/pending-exports-slice';

const log = createLogger('PendingExportRecovery');

interface RecoveryStore {
  dispatch: (action: { type: string; payload?: unknown }) => unknown;
  getState: () => { pendingExports?: PendingExportsState };
}

export interface PendingExportRecoveryDeps {
  readonly list: Pick<PendingExportStore, 'list' | 'remove'>;
  /** The list after the load-time repair, with the recording folders that
   *  have no entry; without it the list file alone is read. */
  readonly loadUnfinished?: () => Promise<UnfinishedRecordings>;
  /** The current store (it is swapped per recording). */
  readonly getStore: () => RecoveryStore;
  /**
   * Build the zip from the recording's OPFS folder (with its ref points),
   * reporting each file added through `onProgress`.
   */
  readonly exportZip: (
    scenarioName: string,
    sessionName: string,
    options: { onProgress: (progress: ZipExportProgress) => void }
  ) => Promise<ZipExportResult>;
  /** Share or download; resolves true when the file left the page. */
  readonly share: (blob: Blob, filename: string) => Promise<boolean>;
  readonly confirm: (options: {
    message: string;
    confirmLabel?: string;
    cancelLabel?: string;
  }) => Promise<boolean>;
  readonly showError: (message: string) => void;
  /** The clock and the progress throttle interval, for tests. */
  readonly now?: () => number;
  readonly progressIntervalMs?: number;
}

export interface PendingExportRecovery {
  /** Read the list from OPFS into the current store. Never rejects. */
  refresh(): Promise<void>;
  /**
   * The row's main button: package a listed recording, or share its zip
   * when it is already packaged. Never rejects.
   */
  packageOrShare(sessionName: string): Promise<void>;
  /** Remove a listed recording from the list, after confirmation. Never rejects. */
  dismiss(sessionName: string): Promise<void>;
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** The text for a failed packaging; a vanished folder gets its own. */
function packagingErrorText(sessionName: string, err: unknown): string {
  if (err instanceof Error && err.name === 'RecordingNotFoundError') {
    return `${sessionName} is no longer on this device: its files are gone. Tap Remove from list.`;
  }
  return `Could not package ${sessionName}: ${messageOf(err)}. It is still stored on this device.`;
}

export function createPendingExportRecovery(
  deps: PendingExportRecoveryDeps
): PendingExportRecovery {
  const state = () => selectPendingExports(deps.getStore().getState());
  /** The one packaged zip waiting for Share (a Blob, so not in the store). */
  let kept: { readonly sessionName: string; readonly blob: Blob } | null = null;

  /** Mark the row busy; false when a row is already busy or it is not listed. */
  function claim(sessionName: string): boolean {
    // Already busy (this row too): a second tap must not run it twice.
    if (state().busySession !== null) return false;
    deps.getStore().dispatch(recoveryStarted(sessionName));
    if (state().busySession !== sessionName) return false;
    // The store dropped any other ready row; drop its Blob too.
    if (kept && kept.sessionName !== state().readySession) kept = null;
    return true;
  }

  async function refresh(): Promise<void> {
    try {
      if (deps.loadUnfinished) {
        const found = await deps.loadUnfinished();
        deps.getStore().dispatch(pendingExportsLoaded(found.entries));
        deps.getStore().dispatch(unlistedRecordingsFound(found.unlisted));
        return;
      }
      deps.getStore().dispatch(pendingExportsLoaded(await deps.list.list()));
    } catch (err) {
      log.warn('Could not read the list of unpackaged recordings:', err);
      deps.getStore().dispatch(unfinishedLoadFailed());
    }
  }

  async function packageOrShare(sessionName: string): Promise<void> {
    const entry = state().entries.find((e) => e.sessionName === sessionName);
    if (!entry || !claim(sessionName)) return;
    // The job reports to the store that claimed its row, not to whichever
    // is current when it reports: the slice matches a job by session name
    // only, so a job of an earlier store would otherwise drive a newer
    // store's job for the same recording.
    const store = deps.getStore();
    const ready =
      state().readySession === sessionName && kept?.sessionName === sessionName
        ? kept
        : null;
    try {
      if (ready) await shareKept(ready);
      else await packageOne(store, entry.scenarioName, sessionName);
    } finally {
      store.dispatch(recoveryEnded(sessionName));
    }
  }

  /**
   * Why the job's row is no longer on screen, or null when it is. A store
   * swapped away shows its row no more, and a row that left the list (a
   * share of an earlier store delivered) may have freed the store for
   * another row.
   */
  function rowGone(store: RecoveryStore, sessionName: string): string | null {
    if (deps.getStore() !== store) {
      return 'the store was swapped while it was built';
    }
    if (selectPendingExports(store.getState()).busySession !== sessionName) {
      return 'its row left the list while it was built';
    }
    return null;
  }

  async function packageOne(
    store: RecoveryStore,
    scenarioName: string,
    sessionName: string
  ): Promise<void> {
    try {
      const { blob } = await deps.exportZip(scenarioName, sessionName, {
        onProgress: throttleProgress(
          ({ filesDone, filesTotal }) =>
            store.dispatch(
              recoveryProgressed({ sessionName, filesDone, filesTotal })
            ),
          { now: deps.now, intervalMs: deps.progressIntervalMs }
        ),
      });
      if (!(blob instanceof Blob)) throw new Error('Packaging produced no zip');
      // A zip for a row no longer on screen is dropped rather than
      // overwrite the current row's kept one.
      const gone = rowGone(store, sessionName);
      if (gone) {
        log.info(`Dropped the zip of ${sessionName}: ${gone}`);
        return;
      }
      kept = { sessionName, blob };
      store.dispatch(recoveryReady(sessionName));
    } catch (err) {
      // The toast is app-global: it names only a row still on screen. A row
      // gone is only logged, with the reason, so the silence is explainable.
      const gone = rowGone(store, sessionName);
      if (gone) {
        log.error(
          `Packaging ${sessionName} from the list failed (not shown: ${gone}):`,
          err
        );
        return;
      }
      log.error(`Packaging ${sessionName} from the list failed:`, err);
      deps.showError(packagingErrorText(sessionName, err));
    }
  }

  async function shareKept(zip: {
    readonly sessionName: string;
    readonly blob: Blob;
  }): Promise<void> {
    // `share` never rejects and shows its own failure.
    if (!(await deps.share(zip.blob, `${zip.sessionName}.zip`))) return;
    // A delivered share keeps the row and the recording's folder: a share
    // proves nothing about the zip that arrived, so only a verified write
    // to the picked file or a confirmed loss releases it. The zip stays
    // ready for another share.
    log.info(`Shared ${zip.sessionName}; it stays listed until completed`);
  }

  async function dismiss(sessionName: string): Promise<void> {
    if (!state().entries.some((e) => e.sessionName === sessionName)) return;
    if (!claim(sessionName)) return;
    // The claim ends in the store that took it: the current store may be
    // packaging the same recording by the time the confirm closes.
    const store = deps.getStore();
    try {
      const ok = await deps.confirm({
        message: `Remove ${sessionName} from this list? Its files stay on this device, but the app will no longer offer to package it.`,
        confirmLabel: 'Remove',
        cancelLabel: 'Keep',
      });
      if (!ok) return;
      // The reload goes to the store current once the removal is done: that
      // is the list on screen.
      const entry = state().entries.find((e) => e.sessionName === sessionName);
      if (entry === undefined) return;
      const next = await deps.list.remove(entry);
      deps.getStore().dispatch(pendingExportsLoaded(next));
    } catch (err) {
      log.error(`Removing ${sessionName} from the list failed:`, err);
      deps.showError(
        `Could not remove ${sessionName} from the list - see logs.`
      );
    } finally {
      store.dispatch(recoveryEnded(sessionName));
    }
  }

  return { refresh, packageOrShare, dismiss };
}
