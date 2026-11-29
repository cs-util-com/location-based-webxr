/**
 * The setup screen's recovery for recordings that were never packaged:
 * load the durable list into the store, package one and hand it to the
 * share sheet, or drop it from the list on confirmation. The list itself is
 * `storage/pending-exports.ts`; the view is `ui/pending-exports-view.ts`.
 * See pending-export-recovery.ts.md.
 */

import type { ZipExportResult } from 'gps-plus-slam-app-framework/storage/zip-export';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import type { PendingExportStore } from '../storage/pending-exports';
import {
  pendingExportsLoaded,
  recoveryEnded,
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
  readonly list: PendingExportStore;
  /** The current store (it is swapped per recording). */
  readonly getStore: () => RecoveryStore;
  /** Build the zip from the recording's OPFS folder. */
  readonly exportZip: (
    scenarioName: string,
    sessionName: string
  ) => Promise<ZipExportResult>;
  /** Share or download; resolves true when the file left the page. */
  readonly share: (blob: Blob, filename: string) => Promise<boolean>;
  readonly confirm: (options: {
    message: string;
    confirmLabel?: string;
    cancelLabel?: string;
  }) => Promise<boolean>;
  readonly showError: (message: string) => void;
}

export interface PendingExportRecovery {
  /** Read the list from OPFS into the current store. Never rejects. */
  refresh(): Promise<void>;
  /** Package a listed recording and share it. Never rejects. */
  packageAndShare(sessionName: string): Promise<void>;
  /** Remove a listed recording from the list, after confirmation. Never rejects. */
  dismiss(sessionName: string): Promise<void>;
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function createPendingExportRecovery(
  deps: PendingExportRecoveryDeps
): PendingExportRecovery {
  const state = () => selectPendingExports(deps.getStore().getState());

  /** Mark the row busy; false when a row is already busy or it is not listed. */
  function claim(sessionName: string): boolean {
    // Already busy (this row too): a second tap must not run it twice.
    if (state().busySession !== null) return false;
    deps.getStore().dispatch(recoveryStarted(sessionName));
    return state().busySession === sessionName;
  }

  async function refresh(): Promise<void> {
    try {
      deps.getStore().dispatch(pendingExportsLoaded(await deps.list.list()));
    } catch (err) {
      log.warn('Could not read the list of unpackaged recordings:', err);
    }
  }

  async function packageAndShare(sessionName: string): Promise<void> {
    const entry = state().entries.find((e) => e.sessionName === sessionName);
    if (!entry || !claim(sessionName)) return;
    try {
      const { blob } = await deps.exportZip(entry.scenarioName, sessionName);
      if (!(blob instanceof Blob)) throw new Error('Packaging produced no zip');
      const delivered = await deps.share(blob, `${sessionName}.zip`);
      // Off the list only once the zip left the page: a cancelled share
      // keeps the recording reachable.
      if (delivered) {
        deps
          .getStore()
          .dispatch(pendingExportsLoaded(await deps.list.remove(sessionName)));
      }
    } catch (err) {
      log.error(`Packaging ${sessionName} from the list failed:`, err);
      deps.showError(
        `Could not package ${sessionName}: ${messageOf(err)}. It is still stored on this device.`
      );
    } finally {
      deps.getStore().dispatch(recoveryEnded());
    }
  }

  async function dismiss(sessionName: string): Promise<void> {
    if (!state().entries.some((e) => e.sessionName === sessionName)) return;
    if (!claim(sessionName)) return;
    try {
      const ok = await deps.confirm({
        message: `Remove ${sessionName} from this list? Its files stay on this device, but the app will no longer offer to package it.`,
        confirmLabel: 'Remove',
        cancelLabel: 'Keep',
      });
      if (!ok) return;
      deps
        .getStore()
        .dispatch(pendingExportsLoaded(await deps.list.remove(sessionName)));
    } catch (err) {
      log.error(`Removing ${sessionName} from the list failed:`, err);
      deps.showError(
        `Could not remove ${sessionName} from the list - see logs.`
      );
    } finally {
      deps.getStore().dispatch(recoveryEnded());
    }
  }

  return { refresh, packageAndShare, dismiss };
}
