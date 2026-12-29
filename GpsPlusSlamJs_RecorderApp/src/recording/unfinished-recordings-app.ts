/**
 * The unfinished-recordings rules (`unfinished-recordings.ts`) bound to
 * this page: its OPFS folder, its recordings list, its Web Locks, its kept
 * file handles and its storage's current session.
 *
 * @see unfinished-recordings-app.ts.md
 */

import { resetSessionHandles } from 'gps-plus-slam-app-framework/storage/opfs-storage';
import type { ZipExportContributor } from 'gps-plus-slam-app-framework/storage/zip-export';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import { pendingExportStore } from '../storage/pending-exports';
import { pickedZipHandles } from '../storage/picked-zip-handles';
import { getCurrentSessionRef } from '../storage/scenario-storage';
import {
  keepZipOnlyEntries,
  keptZipOnlyEntries,
} from '../storage/zip-only-entries';
import {
  APP_DIR,
  countFolderFiles,
  openScenarioFolder,
  openSessionFolder,
  ownSessionLockKeys,
  type SessionFolderRef,
} from '../storage/session-folders';
import {
  loadUnfinished,
  releaseUnfinished,
  type ReleaseOutcome,
  type ReleaseProof,
  type UnfinishedDeps,
  type UnfinishedRecordings,
} from './unfinished-recordings';

const log = createLogger('UnfinishedRecordingsApp');

/** Whether this page records now; bound by `main.ts` to its store. No
 *  recording can run before that, so the default is false. */
let recordingActive: () => boolean = () => false;

/** Bind the probe of whether this page is recording now. */
export function bindRecordingActive(probe: () => boolean): void {
  recordingActive = probe;
}

async function appDir(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(APP_DIR, { create: true });
}

function appDeps(): UnfinishedDeps {
  return {
    appDir,
    list: pendingExportStore,
    locks: typeof navigator === 'undefined' ? undefined : navigator.locks,
    ownLockKeys: ownSessionLockKeys,
    handles: pickedZipHandles,
    isCurrentSession: (ref) => {
      const current = getCurrentSessionRef();
      return (
        current !== null &&
        current.scenarioName === ref.scenarioName &&
        current.sessionName === ref.sessionName
      );
    },
    resetSessionHandles,
    isRecordingActive: () => recordingActive(),
  };
}

/** The page's unfinished recordings, after the load-time repair. */
export function loadUnfinishedRecordings(): Promise<UnfinishedRecordings> {
  return loadUnfinished(appDeps());
}

/** Release `ref` with `proof` (see `releaseUnfinished`). Never rejects. */
export function releaseRecordingFolder(
  ref: SessionFolderRef,
  proof: ReleaseProof
): Promise<ReleaseOutcome> {
  return releaseUnfinished(ref, proof, appDeps());
}

/** The file count of `ref`'s folder, or null when it cannot be read. */
export async function countRecordingFiles(
  ref: SessionFolderRef
): Promise<number | null> {
  try {
    const folder = await openSessionFolder(await appDir(), ref);
    return folder === null ? null : await countFolderFiles(folder);
  } catch (err) {
    log.warn('Could not count the recording files:', err);
    return null;
  }
}

/** Keep what only `zip`, the zip of `ref`, has. Rejects when it is not all
 *  kept: the zip must not be written to then. With `inDoubt` a sign that the
 *  zip is in doubt stays all the same. */
export async function keepZipOnly(
  ref: SessionFolderRef,
  zip: Blob,
  options?: { readonly inDoubt?: boolean }
): Promise<void> {
  await keepZipOnlyEntries(await appDir(), ref, zip, options);
}

/** What was kept so of `ref`; empty when nothing was, it cannot be read or the
 *  storage did not answer: the completion goes on without it, and the release
 *  looks again. Never rejects. */
export async function recallZipOnly(
  ref: SessionFolderRef
): Promise<readonly ZipExportContributor[]> {
  try {
    const kept = await keptZipOnlyEntries(await appDir(), ref);
    return kept.kind === 'kept' ? kept.parts : [];
  } catch (err) {
    log.warn('What only the zip had cannot be looked for:', err);
    return [];
  }
}

/** `ref`'s folder and its scenario folder (null for the flat layout), or
 *  null when the folder is gone. Rejects when OPFS cannot be read. */
export async function openRecording(ref: SessionFolderRef): Promise<{
  session: FileSystemDirectoryHandle;
  scenario: FileSystemDirectoryHandle | null;
} | null> {
  const dir = await appDir();
  const session = await openSessionFolder(dir, ref);
  if (session === null) return null;
  return { session, scenario: await openScenarioFolder(dir, ref) };
}
