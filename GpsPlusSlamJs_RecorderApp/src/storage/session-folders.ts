/**
 * The Recorder's recording folders in OPFS, as one list across both
 * layouts: `gps-plus-slam/scenarios/<scenario>/<session>/` and the legacy
 * flat `gps-plus-slam/sessions/<session>/`. Listing, opening, the Web Lock
 * key of a folder, and the one delete this app does to a recording.
 *
 * The delete removes exactly one session folder, and the file beside it with
 * what only its zip has. It never touches the
 * scenario folder, its `refPoints/` (every session's reference points, read
 * at each Start), the Tour Viewer's `tour-viewer/`, or the list files in
 * `gps-plus-slam/`.
 *
 * @see session-folders.ts.md
 */

import {
  holdFolderLock,
  type FolderLocks,
} from 'gps-plus-slam-app-framework/storage/folder-locks';
import { listDirectoryFiles } from 'gps-plus-slam-app-framework/storage/zip-export';

/** The app's folder under the OPFS root. */
export const APP_DIR = 'gps-plus-slam';
const SCENARIOS_DIR = 'scenarios';
const FLAT_SESSIONS_DIR = 'sessions';
/** The scenario's reference points: a folder next to its sessions that is
 *  never a session. */
const REF_POINTS_DIR = 'refPoints';

/**
 * The family of the Web Locks this app holds on its recording folders,
 * `<prefix><scenarios/<scenario>/<session> | sessions/<session>>`. The Tour
 * Viewer's locks are `gps-plus-slam/tour-viewer/<name>`, which never equals
 * a key of this app.
 */
export const SESSION_LOCK_PREFIX = `${APP_DIR}/`;

/** One recording folder. `scenarioName` is '' for the legacy flat
 *  `sessions/` layout. */
export interface SessionFolderRef {
  readonly scenarioName: string;
  readonly sessionName: string;
}

const MAX_NAME_LENGTH = 200;

/** A name that is safe as one OPFS path part. */
export function isFolderName(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= MAX_NAME_LENGTH &&
    !/[/\\]/.test(value) &&
    value !== '.' &&
    value !== '..' &&
    !value.startsWith('..')
  );
}

/** Whether `ref` names a folder this module may list or delete. */
function isSessionRef(ref: SessionFolderRef): boolean {
  return (
    isFolderName(ref.sessionName) &&
    ref.sessionName !== REF_POINTS_DIR &&
    (ref.scenarioName === '' || isFolderName(ref.scenarioName))
  );
}

/** The folder's key under {@link SESSION_LOCK_PREFIX}. */
export function sessionLockKey(ref: SessionFolderRef): string {
  return ref.scenarioName === ''
    ? `${FLAT_SESSIONS_DIR}/${ref.sessionName}`
    : `${SCENARIOS_DIR}/${ref.scenarioName}/${ref.sessionName}`;
}

/** The keys this page holds (it holds each until it goes). */
const ownKeys = new Set<string>();

/**
 * Hold `ref`'s Web Lock for the rest of the page's life. Call it BEFORE
 * the folder is created, so another page never sees the folder unlocked
 * while this one records into it. False (logged by the caller) when the
 * lock could not be had: the recording still goes ahead, since refusing
 * a Start over a missing lock would cost the walk.
 */
export async function holdSessionFolder(
  locks: FolderLocks | undefined,
  ref: SessionFolderRef
): Promise<boolean> {
  const key = sessionLockKey(ref);
  const held = await holdFolderLock(locks, SESSION_LOCK_PREFIX, key);
  if (held) ownKeys.add(key);
  return held;
}

/** The keys of the folders this page holds. */
export function ownSessionLockKeys(): ReadonlySet<string> {
  return ownKeys;
}

function isNotFound(err: unknown): boolean {
  return (
    (err as { readonly name?: unknown } | null)?.name === 'NotFoundError' ||
    (err as { readonly name?: unknown } | null)?.name === 'TypeMismatchError'
  );
}

/** A sub-directory, or null when it does not exist. Other failures reject. */
async function subdirOrNull(
  dir: FileSystemDirectoryHandle,
  name: string
): Promise<FileSystemDirectoryHandle | null> {
  try {
    return await dir.getDirectoryHandle(name);
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

/** The directory that holds `ref`'s folder, or null when it is gone. */
async function parentOf(
  appDir: FileSystemDirectoryHandle,
  ref: SessionFolderRef
): Promise<FileSystemDirectoryHandle | null> {
  if (ref.scenarioName === '') return subdirOrNull(appDir, FLAT_SESSIONS_DIR);
  const scenarios = await subdirOrNull(appDir, SCENARIOS_DIR);
  return scenarios === null ? null : subdirOrNull(scenarios, ref.scenarioName);
}

/** Whether a directory looks like a recording: it holds `actions/` or a
 *  `session.json`. Anything else (a stray folder) is never listed. */
async function looksLikeSession(
  folder: FileSystemDirectoryHandle
): Promise<boolean> {
  for await (const [name, handle] of folder.entries()) {
    if (name === 'actions' && handle.kind === 'directory') return true;
    if (name === 'session.json' && handle.kind === 'file') return true;
  }
  return false;
}

/** The session folders directly in `parent`, as refs of `scenarioName`. */
async function sessionsIn(
  parent: FileSystemDirectoryHandle,
  scenarioName: string
): Promise<SessionFolderRef[]> {
  const names: string[] = [];
  for await (const [name, handle] of parent.entries()) {
    if (handle.kind === 'directory') names.push(name);
  }
  const refs: SessionFolderRef[] = [];
  for (const sessionName of names) {
    const ref = { scenarioName, sessionName };
    if (!isSessionRef(ref)) continue;
    try {
      if (
        await looksLikeSession(await parent.getDirectoryHandle(sessionName))
      ) {
        refs.push(ref);
      }
    } catch {
      // Unreadable: left out. A folder left out is neither listed nor
      // deleted, which is the safe direction.
    }
  }
  return refs;
}

/**
 * Every recording folder of this app, scenario folders first, then the
 * legacy flat `sessions/`. A scenario that cannot be read is left out.
 */
export async function listSessionFolders(
  appDir: FileSystemDirectoryHandle
): Promise<SessionFolderRef[]> {
  const refs: SessionFolderRef[] = [];
  const scenarios = await subdirOrNull(appDir, SCENARIOS_DIR);
  if (scenarios !== null) {
    const scenarioNames: string[] = [];
    for await (const [name, handle] of scenarios.entries()) {
      if (handle.kind === 'directory' && isFolderName(name)) {
        scenarioNames.push(name);
      }
    }
    for (const scenarioName of scenarioNames) {
      try {
        const scenario = await scenarios.getDirectoryHandle(scenarioName);
        refs.push(...(await sessionsIn(scenario, scenarioName)));
      } catch {
        // Unreadable scenario: left out.
      }
    }
  }
  const flat = await subdirOrNull(appDir, FLAT_SESSIONS_DIR);
  if (flat !== null) refs.push(...(await sessionsIn(flat, '')));
  return refs;
}

/** `ref`'s folder, or null when it is gone. Other failures reject. */
export async function openSessionFolder(
  appDir: FileSystemDirectoryHandle,
  ref: SessionFolderRef
): Promise<FileSystemDirectoryHandle | null> {
  if (!isSessionRef(ref)) return null;
  const parent = await parentOf(appDir, ref);
  return parent === null ? null : subdirOrNull(parent, ref.sessionName);
}

/** The scenario folder of `ref` (null for the flat layout or when gone). */
export async function openScenarioFolder(
  appDir: FileSystemDirectoryHandle,
  ref: SessionFolderRef
): Promise<FileSystemDirectoryHandle | null> {
  if (ref.scenarioName === '') return null;
  return parentOf(appDir, ref);
}

/** Every file under a folder, counted (the delete's last check). */
export async function countFolderFiles(
  folder: FileSystemDirectoryHandle
): Promise<number> {
  let count = 0;
  for await (const handle of folder.values()) {
    if (handle.kind === 'file') count += 1;
    else
      count += await countFolderFiles(
        await folder.getDirectoryHandle(handle.name)
      );
  }
  return count;
}

const IMAGE_FILE = /\.(jpe?g|png|webp)$/i;

/** One file under a session folder, using the zip writer's relative path. */
export interface SessionFileEntry {
  readonly relativePath: string;
  readonly size: number;
  readonly isImage: boolean;
}

/**
 * Every file under `folder`, using the framework zip writer's
 * {@link listDirectoryFiles} walk so relative paths stay identical to what
 * `zip-export.ts` writes into a session zip, with each file's byte size and
 * whether it is an image. When `onFile` is given, it is called after each
 * file's metadata is read.
 */
export async function listSessionFiles(
  folder: FileSystemDirectoryHandle,
  onFile?: (filesRead: number) => void
): Promise<SessionFileEntry[]> {
  const files = await listDirectoryFiles(folder);
  const out: SessionFileEntry[] = [];
  for (const entry of files) {
    const file = await (
      await entry.dirHandle.getFileHandle(entry.name)
    ).getFile();
    out.push({
      relativePath: entry.relativePath,
      size: file.size,
      isImage: IMAGE_FILE.test(entry.name),
    });
    onFile?.(out.length);
  }
  return out;
}

/** What a folder holds, for its card: its image files and the size of all
 *  its files, nested folders included. Rejects when it cannot be read. */
export async function measureFolder(
  folder: FileSystemDirectoryHandle
): Promise<{ images: number; bytes: number }> {
  let images = 0;
  let bytes = 0;
  for await (const handle of folder.values()) {
    if (handle.kind === 'file') {
      if (IMAGE_FILE.test(handle.name)) images += 1;
      bytes += (await (await folder.getFileHandle(handle.name)).getFile()).size;
    } else {
      const inner = await measureFolder(
        await folder.getDirectoryHandle(handle.name)
      );
      images += inner.images;
      bytes += inner.bytes;
    }
  }
  return { images, bytes };
}

/** The file beside a session's folder with what only its zip has
 *  (`zip-only-entries.ts`). A file, so it is never listed as a recording. */
const zipOnlyFileName = (ref: SessionFolderRef): string =>
  `${ref.sessionName}.zip-only`;

/** That file of `ref`, or null when there is none; with `create` it is made,
 *  and null means that the folder it belongs beside is gone. */
export async function openZipOnlyFile(
  appDir: FileSystemDirectoryHandle,
  ref: SessionFolderRef,
  options: { readonly create?: boolean } = {}
): Promise<FileSystemFileHandle | null> {
  if (!isSessionRef(ref)) return null;
  const parent = await parentOf(appDir, ref);
  try {
    return parent === null
      ? null
      : await parent.getFileHandle(zipOnlyFileName(ref), options);
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

/** Removes that file, when there is one. Rejects when OPFS refuses. */
export async function removeZipOnlyFile(
  appDir: FileSystemDirectoryHandle,
  ref: SessionFolderRef
): Promise<void> {
  if ((await openZipOnlyFile(appDir, ref)) === null) return;
  const parent = await parentOf(appDir, ref);
  await parent?.removeEntry(zipOnlyFileName(ref));
}

/**
 * Remove `ref`'s folder and everything in it: `removeEntry(<session>,
 * { recursive: true })` on its parent, then the file beside it with what only
 * its zip has, and nothing else. `absent` when the folder was gone already.
 * Rejects for a ref that is not a session folder (a scenario's `refPoints/`,
 * an unsafe name) and when OPFS refuses.
 */
export async function deleteSessionFolder(
  appDir: FileSystemDirectoryHandle,
  ref: SessionFolderRef
): Promise<'deleted' | 'absent'> {
  if (!isSessionRef(ref)) {
    throw new Error(`Not a session folder: ${sessionLockKey(ref)}`);
  }
  const parent = await parentOf(appDir, ref);
  if (parent === null) return 'absent';
  const there = (await subdirOrNull(parent, ref.sessionName)) !== null;
  if (there) await parent.removeEntry(ref.sessionName, { recursive: true });
  await removeZipOnlyFile(appDir, ref);
  return there ? 'deleted' : 'absent';
}
