/**
 * The recordings whose zip is not known to be complete, and the one way
 * their browser copy is ever deleted.
 *
 * - THE LIST. Every entry of `pending-exports.json` whose folder exists,
 *   plus every recording folder in OPFS without an entry (a recording of an
 *   older version, the legacy flat `sessions/` included). A folder whose
 *   Web Lock another page holds belongs to a live recording there: it is
 *   neither listed nor touched.
 * - THE RELEASE. A folder is deleted only with a proof: a zip written to a
 *   picked file whose size read back equals the bytes written (and the
 *   folder holds no file it did not hold when that zip was built), or a
 *   loss the user confirmed. A zip that may have been written to a second
 *   time (something was kept of it beside the folder) must also hold every
 *   byte of the browser copy (`rewritten-zip.ts`). The order is fixed so a crash at any step
 *   leaves either the folder and its entry, or nothing: mark the entry
 *   released, delete the folder, remove the entry.
 * - THE REPAIR. A load finishes what a crash interrupted: a released entry
 *   gets its delete and goes; an entry whose folder is gone goes, so no
 *   card ever stands for nothing.
 *
 * @see unfinished-recordings.ts.md
 */

import {
  heldFolderLocks,
  type FolderLocks,
} from 'gps-plus-slam-app-framework/storage/folder-locks';
import {
  recordingStartOf,
  SESSION_METADATA_FILE,
} from 'gps-plus-slam-app-framework/storage/orphan-session-metadata';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import type {
  PendingExport,
  PendingExportStore,
} from '../storage/pending-exports';
import type { PickedZipHandles } from '../storage/picked-zip-handles';
import {
  countFolderFiles,
  deleteSessionFolder,
  listSessionFolders,
  openSessionFolder,
  removeZipOnlyFile,
  SESSION_LOCK_PREFIX,
  sessionLockKey,
  type SessionFolderRef,
} from '../storage/session-folders';
import { keptZipOnlyEntries } from '../storage/zip-only-entries';
import type { ZipIdentity } from './complete-zip';
import { hasBareEndMarkerLastAction } from './match-picked-zips';
import {
  rewrittenZipFault,
  type RewrittenZipFault,
  type ZipToCompare,
} from './rewritten-zip';

const log = createLogger('UnfinishedRecordings');

/** A recording folder that is no list entry: found by the scan alone. */
interface UnlistedRecording extends SessionFolderRef {
  /** The start its folder name carries, or null for another name. */
  readonly recordedAt: number | null;
}

export interface UnfinishedRecordings {
  /** The listed recordings whose folder exists, none released. */
  readonly entries: readonly PendingExport[];
  /** The recording folders without an entry. */
  readonly unlisted: readonly UnlistedRecording[];
}

/** What shows the bytes of the zip, for one that may have been written to a
 *  second time: the zip, or that its writer has just compared them all. */
type ZipBytes = ZipToCompare | 'compared';

/** Why a folder may be deleted. */
export type ReleaseProof =
  /** A complete zip was written to a picked file. */
  | {
      readonly kind: 'verified-write';
      readonly bytes: number;
      readonly sizeReadBack: number | null;
      /** The folder's file count when that zip was built. */
      readonly filesInZip: number;
      readonly zip?: ZipBytes;
    }
  /** A picked zip on the phone matched this recording and holds every file
   *  of the browser copy with equal uncompressed size (or misses only the
   *  bare highest-numbered `recording/endSession` marker when `endMarkerOnly`
   *  is true). */
  | {
      readonly kind: 'matched-zip';
      readonly identity: ZipIdentity;
      readonly filesChecked: number;
      readonly filesFound: number;
      readonly endMarkerOnly?: boolean;
      readonly zip?: ZipBytes;
    }
  /** The user confirmed that the recording is to be lost. */
  | { readonly kind: 'accepted-loss'; readonly confirmed: true };

export type ReleaseOutcome =
  | { readonly kind: 'released' }
  /** Nothing was deleted, for `reason`. */
  | { readonly kind: 'refused'; readonly reason: ReleaseRefusal }
  /** The entry was marked released, then a later step failed: part of the
   *  folder may be gone already, and the next {@link loadUnfinished}
   *  deletes the rest. */
  | { readonly kind: 'interrupted' };

type ReleaseRefusal =
  /** The zip may have been written to a second time, and its bytes do not
   *  prove it whole. */
  | RewrittenZipFault
  /** The proof does not hold (size differs, nothing written, no confirm). */
  | 'unproven'
  /** The folder holds files the zip does not: written after it was built. */
  | 'grown'
  /** The folder has no `session.json`, so its zip would be refused when
   *  read; the browser copy stays until one is written or the loss is
   *  accepted. */
  | 'no-metadata'
  /** Another page records into the folder. */
  | 'locked'
  /** This page is recording into the folder right now. */
  | 'recording'
  /** A step before the mark failed: the folder could not be read or the
   *  list not saved. */
  | 'storage-failed';

export interface UnfinishedDeps {
  readonly appDir: () => Promise<FileSystemDirectoryHandle>;
  readonly list: PendingExportStore;
  readonly locks: FolderLocks | undefined;
  /** The lock keys this page holds itself (its own folders are not
   *  another page's live recording). */
  readonly ownLockKeys: () => ReadonlySet<string>;
  readonly handles: PickedZipHandles;
  /** Whether `ref` is the folder this page's storage has open. */
  readonly isCurrentSession: (ref: SessionFolderRef) => boolean;
  /** Drops this page's open handles into the current folder. */
  readonly resetSessionHandles: () => void;
  /** Whether this page is recording now (into its current folder). */
  readonly isRecordingActive: () => boolean;
  readonly now?: () => number;
}

function refOf(entry: PendingExport): SessionFolderRef {
  return { scenarioName: entry.scenarioName, sessionName: entry.sessionName };
}

/** The keys another page holds: housekeeping keeps off them. */
async function lockedElsewhere(deps: UnfinishedDeps): Promise<Set<string>> {
  const held = await heldFolderLocks(deps.locks, SESSION_LOCK_PREFIX);
  for (const own of deps.ownLockKeys()) held.delete(own);
  return held;
}

/** Whether `ref`'s folder exists; null when that could not be read. */
async function folderExists(
  appDir: FileSystemDirectoryHandle,
  ref: SessionFolderRef
): Promise<boolean | null> {
  try {
    return (await openSessionFolder(appDir, ref)) !== null;
  } catch (err) {
    log.warn(`Could not read ${sessionLockKey(ref)}:`, err);
    return null;
  }
}

/** Delete a released entry's folder (if still there), then the entry. */
async function finishRelease(
  appDir: FileSystemDirectoryHandle,
  entry: PendingExport,
  deps: UnfinishedDeps
): Promise<void> {
  const ref = refOf(entry);
  if (deps.isCurrentSession(ref)) deps.resetSessionHandles();
  await deleteSessionFolder(appDir, ref);
  await deps.list.remove(ref);
  await deps.handles.forget(sessionLockKey(refOf(entry)));
}

/**
 * Repair one unlocked entry at load and say whether it is shown: a released
 * entry has its release finished, an entry whose folder is gone is removed,
 * neither is shown (also when the repair fails; the next load retries it).
 * A folder that cannot be read keeps its entry shown.
 */
async function keepsCard(
  appDir: FileSystemDirectoryHandle,
  entry: PendingExport,
  key: string,
  deps: UnfinishedDeps
): Promise<boolean> {
  const exists = await folderExists(appDir, refOf(entry));
  try {
    if (entry.released === true) {
      await finishRelease(appDir, entry, deps);
      log.info(`Finished the interrupted release of ${key}`);
    } else if (exists === false) {
      // What was kept beside the folder goes too, but never on one look alone:
      // for a folder that is there after all it is the only copy of what only
      // the zip had. The folder itself is never deleted here.
      if ((await openSessionFolder(appDir, refOf(entry))) === null) {
        await removeZipOnlyFile(appDir, refOf(entry));
      }
      await deps.list.remove(refOf(entry));
      await deps.handles.forget(sessionLockKey(refOf(entry)));
      log.info(`Dropped the entry of ${key}: its folder is gone`);
    }
  } catch (err) {
    log.warn(`Could not repair the entry of ${key}:`, err);
  }
  return entry.released !== true && exists !== false;
}

/**
 * The unfinished recordings, after repairing what a crash left: a released
 * entry's folder is deleted and the entry removed; an entry whose folder is
 * gone is removed. A folder locked by another page is never listed or
 * touched; a folder that cannot be read keeps its entry listed.
 */
export async function loadUnfinished(
  deps: UnfinishedDeps
): Promise<UnfinishedRecordings> {
  const appDir = await deps.appDir();
  const locked = await lockedElsewhere(deps);
  const entries: PendingExport[] = [];
  const listedKeys = new Set<string>();
  for (const entry of await deps.list.list()) {
    const ref = refOf(entry);
    const key = sessionLockKey(ref);
    listedKeys.add(key);
    if (locked.has(key)) continue;
    if (await keepsCard(appDir, entry, key, deps)) entries.push(entry);
  }
  const unlisted: UnlistedRecording[] = [];
  for (const ref of await listSessionFolders(appDir)) {
    const key = sessionLockKey(ref);
    if (listedKeys.has(key) || locked.has(key)) continue;
    unlisted.push({ ...ref, recordedAt: recordingStartOf(ref.sessionName) });
  }
  return { entries, unlisted };
}

function matchedZipProven(
  proof: Extract<ReleaseProof, { kind: 'matched-zip' }>
): boolean {
  if (
    proof.identity !== 'same' ||
    !Number.isInteger(proof.filesChecked) ||
    !Number.isInteger(proof.filesFound) ||
    proof.filesChecked <= 0
  ) {
    return false;
  }
  if (proof.filesFound === proof.filesChecked) return true;
  return (
    proof.endMarkerOnly === true &&
    proof.filesChecked > 1 &&
    proof.filesFound === proof.filesChecked - 1
  );
}

/** Whether the proof allows a delete, before the folder is looked at. */
function proven(proof: ReleaseProof): boolean {
  if (proof.kind === 'accepted-loss') return proof.confirmed === true;
  if (proof.kind === 'matched-zip') return matchedZipProven(proof);
  return (
    proof.bytes > 0 &&
    proof.sizeReadBack === proof.bytes &&
    Number.isInteger(proof.filesInZip) &&
    proof.filesInZip >= 0
  );
}

/** Whether an end-marker-only proof fails its folder check: the folder's
 *  highest-numbered action is not the bare end marker the zip may miss. */
async function endMarkerUnproven(
  folder: FileSystemDirectoryHandle,
  proof: ReleaseProof
): Promise<boolean> {
  if (
    proof.kind !== 'matched-zip' ||
    proof.endMarkerOnly !== true ||
    proof.filesFound !== proof.filesChecked - 1
  ) {
    return false;
  }
  return !(await hasBareEndMarkerLastAction(folder));
}

/** The file count the proof's zip holds for this folder. */
function provenFileCount(proof: ReleaseProof): number {
  if (proof.kind === 'verified-write') return proof.filesInZip;
  return proof.kind === 'matched-zip' ? proof.filesChecked : 0;
}

/** Why `ref`'s folder may not go now, though the proof holds; null when
 *  it may. Rejects when the folder cannot be read. */
async function refusal(
  appDir: FileSystemDirectoryHandle,
  ref: SessionFolderRef,
  proof: ReleaseProof,
  deps: UnfinishedDeps
): Promise<ReleaseRefusal | null> {
  if (deps.isCurrentSession(ref) && deps.isRecordingActive()) {
    return 'recording';
  }
  if ((await lockedElsewhere(deps)).has(sessionLockKey(ref))) return 'locked';
  if (proof.kind === 'accepted-loss') return null;
  // Looked for twice: the delete after this would find a folder that one
  // failed look did not, and nothing about it would have been checked.
  const folder =
    (await openSessionFolder(appDir, ref)) ??
    (await openSessionFolder(appDir, ref));
  if (folder === null) return null;
  if (!(await hasMetadata(folder))) return 'no-metadata';
  if (await endMarkerUnproven(folder, proof)) return 'unproven';
  if ((await countFolderFiles(folder)) > provenFileCount(proof)) {
    return 'grown';
  }
  return bytesRefusal(appDir, ref, folder, proof);
}

/** Why the bytes of a zip that may have been written to a second time do not
 *  prove it whole; null when they do, or for any other zip. */
async function bytesRefusal(
  appDir: FileSystemDirectoryHandle,
  ref: SessionFolderRef,
  folder: FileSystemDirectoryHandle,
  proof: Exclude<ReleaseProof, { kind: 'accepted-loss' }>
): Promise<ReleaseRefusal | null> {
  if (proof.zip === 'compared') return null;
  let kept = await keptZipOnlyEntries(appDir, ref);
  // One failed look must not turn a zip in doubt into one that is not.
  if (kept.kind === 'none') kept = await keptZipOnlyEntries(appDir, ref);
  return kept.kind === 'none'
    ? null
    : rewrittenZipFault(
        folder,
        kept,
        proof.zip,
        proof.kind === 'matched-zip' && proof.endMarkerOnly === true
      );
}

/** Whether `folder` holds a non-empty `session.json`. */
async function hasMetadata(
  folder: FileSystemDirectoryHandle
): Promise<boolean> {
  try {
    const file = await (
      await folder.getFileHandle(SESSION_METADATA_FILE)
    ).getFile();
    return file.size > 0;
  } catch {
    return false;
  }
}

/**
 * Delete `ref`'s browser copy, given `proof`. The steps run in this order,
 * each only after the one before it succeeded: the entry is marked released
 * (added when the recording had none), this page's handles into the folder
 * are dropped when it is the current one, the folder is deleted, the entry
 * and the kept file handle go. A failure before the mark is a
 * `storage-failed` refusal; one after it is `interrupted`, and the next
 * {@link loadUnfinished} finishes that release, as after a crash. Never
 * rejects.
 */
export async function releaseUnfinished(
  ref: SessionFolderRef,
  proof: ReleaseProof,
  deps: UnfinishedDeps
): Promise<ReleaseOutcome> {
  if (!proven(proof)) return { kind: 'refused', reason: 'unproven' };
  const key = sessionLockKey(ref);
  let marked = false;
  try {
    const appDir = await deps.appDir();
    const reason = await refusal(appDir, ref, proof, deps);
    if (reason !== null) return { kind: 'refused', reason };
    // The entry of THIS folder: two scenarios may hold a session of the
    // same name, and the other one's entry must not be marked.
    const listed = (await deps.list.list()).find(
      (e) => sessionLockKey(e) === key
    );
    const entry: PendingExport = {
      ...(listed ?? {
        recordedAt:
          recordingStartOf(ref.sessionName) ?? (deps.now ?? Date.now)(),
      }),
      scenarioName: ref.scenarioName,
      sessionName: ref.sessionName,
    };
    await deps.list.markReleased(entry);
    marked = true;
    await finishRelease(appDir, entry, deps);
    log.info(`Released ${key} (${proof.kind})`);
    return { kind: 'released' };
  } catch (err) {
    log.error(`Could not release ${key}:`, err);
    return marked
      ? { kind: 'interrupted' }
      : { kind: 'refused', reason: 'storage-failed' };
  }
}
