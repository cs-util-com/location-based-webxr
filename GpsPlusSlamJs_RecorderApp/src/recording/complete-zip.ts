/**
 * Completing an unfinished recording's zip: write the whole recording from
 * the browser copy into the zip file on the phone, so nothing is missing
 * from it any more.
 *
 * - THE SAME FILE FIRST. `same-file` asks the browser again for write
 *   access to the file the user picked at Start (its kept handle), and
 *   opens the file picker only when that is unavailable or refused;
 *   `new-file` saves a complete copy under a new name instead.
 * - NEVER ANOTHER RECORDING'S ZIP. A picked file is accepted only when it
 *   is empty or its zip holds an `actions/000001.json` byte-equal to the
 *   session's own; anything else is refused unchanged.
 * - NEVER WORSE THAN BEFORE. Entries of the old zip the rebuild does not
 *   produce (`sparse/`, `qr/`, `diagnostics/`: the session log lived only
 *   in the recording page's memory) are carried over, or taken from what
 *   the browser kept of that zip (`zipOnly`), and the write is
 *   streamed into the file's writable and aborted on any failure, so the
 *   file keeps its old content until a complete zip replaces it.
 * - PROOF BEFORE ANY DELETE. The outcome `written` carries the bytes
 *   streamed, the size read back from the file, and the folder's file count
 *   taken after `prepare` and before the zip was built. It is `verified`
 *   only when the size read back equals the bytes and the file, opened
 *   again, lists as many entries as were written (which also proves its
 *   end-of-archive record is there). The caller deletes the browser copy
 *   only on that proof.
 *
 * @see complete-zip.ts.md
 */

import type { Entry, FileEntry } from '@zip.js/zip.js';
import {
  DecompressionBudget,
  readZipEntryBlob,
} from 'gps-plus-slam-app-framework/storage';
import {
  pickSaveFile,
  pickWritableFile,
  type PickerWindow,
  type SavePickerWindow,
  type WritableFileHandle,
} from 'gps-plus-slam-app-framework/storage/save-target';
import {
  listDirectoryFiles,
  streamSessionZipToFile,
  ZIP_FILE_TYPE,
  type CarriedZipEntry,
  type ZipContributorAddFile,
  type ZipExportContributor,
  type ZipExportProgress,
} from 'gps-plus-slam-app-framework/storage/zip-export';
import {
  appendEntriesToZipFile,
  inspectZipDirectory,
  verifyZipFileSnapshot,
  type ParsedZipDirectory,
  type ZipAppendEntry,
} from 'gps-plus-slam-app-framework/storage/zip-append';
import { ZIP_APPEND_DIRECTORY_LIMITS } from 'gps-plus-slam-app-framework/storage/archive-limits';
import { assertSafeZipEntryPaths } from 'gps-plus-slam-app-framework/storage/zip-entry-path';
import {
  MAX_ACTION_FILE_SIZE,
  withCappedZipEntries,
} from 'gps-plus-slam-app-framework/storage/zip-reader';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import { countFolderFiles } from '../storage/session-folders';

const log = createLogger('CompleteZip');

/** The action file every recording writes first: the identity of a zip. */
const FIRST_ACTION_PATH = 'actions/000001.json';

/**
 * How large a picked zip's directory may be. A recording's own zip holds
 * one entry per image and per action, so an hour-long recording passes the
 * framework's default of 20 000 entries meant for downloaded tours. These
 * are the in-place append's own caps, so the matcher and the append accept
 * the same files; they still stop a file that is no recording from
 * exhausting memory.
 */
export const PICKED_ZIP_LIMITS = ZIP_APPEND_DIRECTORY_LIMITS;

/** Where the complete zip goes. */
export type CompleteTarget = 'same-file' | 'new-file';

/** Result of comparing a picked file against a session folder. */
export type ZipIdentity = 'empty' | 'same' | 'other' | 'unknown' | 'unreadable';

export type CompleteOutcome =
  /** The zip is in the file; `verified` when its size read back equals
   *  what was written and it lists every entry written. */
  | {
      readonly kind: 'written';
      readonly handle: FileSystemFileHandle;
      readonly fileName: string;
      readonly bytes: number;
      readonly sizeReadBack: number | null;
      /** The session folder's file count when the zip was built (after
       *  `prepare`): the release proof's `filesInZip`. */
      readonly filesInZip: number;
      readonly verified: boolean;
      /** An old zip's entries (`qr/`, `sparse/`, `diagnostics/`) were
       *  carried into the file, or what was kept of them; false when it was written from the browser
       *  copy alone, so an old zip beside it still holds what it lacks. */
      readonly carriedOver: boolean;
    }
  /** The picked file holds another recording's zip: nothing was written. */
  | { readonly kind: 'wrong-file'; readonly fileName: string }
  /** The session's own first action cannot be read, so the recorder cannot
   *  verify whether the picked zip belongs to it: nothing was written. */
  | { readonly kind: 'unknown-identity'; readonly fileName: string }
  /** The picked file is not empty and does not read as a zip (it may be
   *  this recording's, damaged): nothing was written. */
  | { readonly kind: 'unreadable-file'; readonly fileName: string }
  /** The picker was dismissed: nothing was written. */
  | { readonly kind: 'cancelled' }
  /** No picker here: nothing was written. */
  | { readonly kind: 'unavailable' }
  /** Nothing usable was written (the picked file is unchanged). */
  | { readonly kind: 'failed'; readonly message: string };

/** What a completion needs. */
export interface CompleteZipRequest {
  /** The recording's folder in OPFS. */
  readonly sessionHandle: FileSystemDirectoryHandle;
  /** The file picked at Start, when its handle was kept. For `same-file`
   *  it is the target; for an empty target (a new file) it is read, when
   *  the browser lets it be, as the old zip whose entries are carried over. */
  readonly storedHandle: WritableFileHandle | null;
  /** The name the save dialog suggests for `new-file`. */
  readonly suggestedName: string;
  /** The zip's extra sections, as the recording's own sync wrote them. */
  readonly contributors: readonly ZipExportContributor[];
  /** What only the recording's zip had, kept in the browser before that zip
   *  was written to again (`storage/zip-only-entries.ts`). Written like the
   *  contributors, and instead of one for the same folder. */
  readonly zipOnly?: readonly ZipExportContributor[];
  /** Runs before the zip is built (the rebuilt `session.json` of a killed
   *  recording, the empty files of killed writes dropped). */
  readonly prepare?: () => Promise<void>;
  readonly onProgress?: (progress: ZipExportProgress) => void;
  readonly win: PickerWindow & SavePickerWindow;
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** A zip entry's path without a leading `./`. */
function entryPath(entry: Entry): string {
  return entry.filename.startsWith('./')
    ? entry.filename.slice(2)
    : entry.filename;
}

export function isFileEntry(entry: Entry): entry is FileEntry {
  return !entry.directory;
}

/** The session's own first action, or null when missing, empty or unreadable. */
export async function readSessionFirstAction(
  sessionHandle: FileSystemDirectoryHandle
): Promise<Uint8Array | null> {
  try {
    const actions = await sessionHandle.getDirectoryHandle('actions');
    const file = await (await actions.getFileHandle('000001.json')).getFile();
    if (file.size === 0) return null;
    return new Uint8Array(await file.arrayBuffer());
  } catch {
    return null;
  }
}

/** Read `actions/000001.json` from a zip's file entries, or null when absent or empty. */
export async function readZipFirstAction(
  files: readonly FileEntry[],
  budget: DecompressionBudget
): Promise<Uint8Array | null> {
  const first = files.find((entry) => entryPath(entry) === FIRST_ACTION_PATH);
  if (first === undefined || first.uncompressedSize === 0) return null;
  const blob = await readZipEntryBlob(
    first,
    budget,
    'application/json',
    MAX_ACTION_FILE_SIZE
  );
  if (blob.size === 0) return null;
  return new Uint8Array(await blob.arrayBuffer());
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  for (let i = 0; i < a.byteLength; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Compare a zip's first action against a session's own first action:
 * `'unknown'` when the session has none, `'same'` when byte-equal, else `'other'`.
 */
export function matchFirstAction(
  zipFirst: Uint8Array | null,
  sessionFirst: Uint8Array | null
): 'same' | 'other' | 'unknown' {
  if (sessionFirst === null) return 'unknown';
  if (zipFirst === null) return 'other';
  return sameBytes(zipFirst, sessionFirst) ? 'same' : 'other';
}

/**
 * Each file path of a zip's entries mapped to its uncompressed size, or to
 * null when the path occurs twice with different sizes (such a path proves
 * no size). The append parser builds the same map from its own reading.
 */
export function zipEntrySizes(
  files: readonly FileEntry[]
): Map<string, number | null> {
  const sizes = new Map<string, number | null>();
  for (const entry of files) {
    const path = entryPath(entry);
    const existing = sizes.get(path);
    if (existing === undefined) {
      sizes.set(path, entry.uncompressedSize);
    } else if (existing !== entry.uncompressedSize) {
      sizes.set(path, null);
    }
  }
  return sizes;
}

/** The files of a zip as zip.js reads them: how many, and each path's size. */
interface ZipJsFiles {
  readonly fileCount: number;
  readonly sizes: ReadonlyMap<string, number | null>;
}

function zipJsFilesOf(files: readonly FileEntry[]): ZipJsFiles {
  return { fileCount: files.length, sizes: zipEntrySizes(files) };
}

async function inspectZipIdentity(
  picked: Blob,
  sessionHandle: FileSystemDirectoryHandle
): Promise<{
  readonly identity: ZipIdentity;
  readonly zipJs: ZipJsFiles | null;
}> {
  if (picked.size === 0) {
    return { identity: 'empty', zipJs: zipJsFilesOf([]) };
  }
  const own = await readSessionFirstAction(sessionHandle);
  try {
    const budget = DecompressionBudget.forArchive(picked.size);
    return await withCappedZipEntries(
      picked,
      async (entries) => {
        const files = entries.filter(isFileEntry);
        if (own === null) {
          return { identity: 'unknown', zipJs: zipJsFilesOf(files) };
        }
        const zipFirst = await readZipFirstAction(files, budget);
        return {
          identity: matchFirstAction(zipFirst, own),
          zipJs: zipJsFilesOf(files),
        };
      },
      PICKED_ZIP_LIMITS
    );
  } catch (err) {
    log.info('The picked file does not read as a zip:', messageOf(err));
    return { identity: 'unreadable', zipJs: null };
  }
}

/**
 * Whether `picked` may be overwritten with the session's zip: `empty`, the
 * session's own zip (`same`), another zip (`other`), a readable zip whose
 * identity cannot be checked because the session has no readable first
 * action (`unknown`), or a file that does not read as a zip at all
 * (`unreadable`: a damaged zip cannot be told apart from any other file,
 * so it is not overwritten either).
 */
export async function zipIdentity(
  picked: Blob,
  sessionHandle: FileSystemDirectoryHandle
): Promise<ZipIdentity> {
  return (await inspectZipIdentity(picked, sessionHandle)).identity;
}

type Resolved =
  | { readonly kind: 'handle'; readonly handle: FileSystemFileHandle }
  | Exclude<
      CompleteOutcome,
      { kind: 'written' | 'wrong-file' | 'unknown-identity' }
    >;

/** Write access to the kept handle, asked in the user's gesture. */
async function grantedStoredHandle(
  handle: WritableFileHandle | null
): Promise<FileSystemFileHandle | null> {
  if (handle === null || typeof handle.requestPermission !== 'function') {
    return null;
  }
  try {
    const state = await handle.requestPermission({ mode: 'readwrite' });
    return state === 'granted' ? handle : null;
  } catch (err) {
    log.info('Write access to the kept zip was refused:', messageOf(err));
    return null;
  }
}

/**
 * Whether the kept handle's file still exists. A zip copied off the phone
 * by USB and deleted there leaves a handle that fails with NotFoundError on
 * every try; the picker is the way on. Any other error is left to the
 * write, which reports it.
 */
async function stillThere(handle: FileSystemFileHandle): Promise<boolean> {
  try {
    await handle.getFile();
    return true;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'NotFoundError') {
      log.info(`The kept ${handle.name} is gone; opening the picker`);
      return false;
    }
    return true;
  }
}

/**
 * The kept zip, as the old zip to carry over into an empty target: only
 * when it reads without a new permission and is this recording's own.
 * Null otherwise; never rejects.
 */
async function keptOldZip(request: CompleteZipRequest): Promise<Blob | null> {
  if (request.storedHandle === null) return null;
  try {
    const file = await request.storedHandle.getFile();
    if (file.size === 0) return null;
    return (await zipIdentity(file, request.sessionHandle)) === 'same'
      ? file
      : null;
  } catch (err) {
    log.info('The kept zip cannot be read for its carry-over:', messageOf(err));
    return null;
  }
}

/** The file the zip goes into, for `target`. Must start in the click. */
async function resolveTarget(
  target: CompleteTarget,
  request: CompleteZipRequest
): Promise<Resolved> {
  if (target === 'same-file') {
    const stored = await grantedStoredHandle(request.storedHandle);
    if (stored !== null && (await stillThere(stored))) {
      return { kind: 'handle', handle: stored };
    }
    const pick = await pickWritableFile(request.win, ZIP_FILE_TYPE);
    switch (pick.kind) {
      case 'picked':
        return pick.writable
          ? { kind: 'handle', handle: pick.handle }
          : { kind: 'failed', message: 'Write access to the zip was refused' };
      case 'unreadable':
        return { kind: 'failed', message: pick.reason };
      case 'cancelled':
        return pick;
      case 'unavailable':
        // No open dialog here: the save dialog still reaches the file.
        break;
    }
  }
  const pick = await pickSaveFile(
    request.win,
    request.suggestedName,
    ZIP_FILE_TYPE
  );
  return pick.kind === 'picked'
    ? { kind: 'handle', handle: pick.handle }
    : pick;
}

/** The old zip's entries, read lazily, for the carry-over. */
function carriedEntries(
  files: readonly FileEntry[],
  budget: DecompressionBudget
): CarriedZipEntry[] {
  return files.map((entry) => ({
    path: entryPath(entry),
    read: () => readZipEntryBlob(entry, budget, 'application/octet-stream'),
  }));
}

/** Collect every entry a rebuild would write, without loading session file contents into memory. */
async function collectRebuildEntries(
  sessionHandle: FileSystemDirectoryHandle,
  contributors: readonly ZipExportContributor[]
): Promise<ZipAppendEntry[]> {
  const out: ZipAppendEntry[] = [];
  const seenPaths = new Set<string>();
  const dirFiles = await listDirectoryFiles(sessionHandle);
  for (const entry of dirFiles) {
    const fileHandle = await entry.dirHandle.getFileHandle(entry.name);
    const file = await fileHandle.getFile();
    seenPaths.add(entry.relativePath);
    out.push({
      path: entry.relativePath,
      size: file.size,
      read: async () =>
        (await entry.dirHandle.getFileHandle(entry.name)).getFile(),
    });
  }
  const seenSubdirs = new Set<string>();
  for (const contributor of contributors) {
    const subdir = contributor.subdir;
    if (!subdir || subdir.includes('/') || subdir.startsWith('.')) {
      throw new Error(
        `ZipExportContributor.subdir must be a non-empty single path segment, got: ${JSON.stringify(
          subdir
        )}`
      );
    }
    if (seenSubdirs.has(subdir)) {
      throw new Error(
        `Duplicate ZipExportContributor.subdir registered: ${subdir}`
      );
    }
    seenSubdirs.add(subdir);
    const addFile: ZipContributorAddFile = (relativePath, blob) => {
      const path = `${subdir}/${relativePath}`;
      assertSafeZipEntryPaths([path]);
      if (!seenPaths.has(path)) {
        seenPaths.add(path);
        out.push({ path, size: blob.size, read: () => Promise.resolve(blob) });
      }
      return Promise.resolve();
    };
    await contributor.contribute(addFile);
  }
  return out;
}

/** Skip the derived `sparse/` contributor when an existing zip already holds
 *  one, so its recorded `sparse/` entries are carried over unchanged. Only
 *  `sparse/` is kept on purpose: the zip's model was built from the live
 *  grid and a replay can never be better than it. The other contributors
 *  (`refPoints/` included) write from the newest data in the browser, which
 *  may hold observations the zip's last sync missed; when such an entry
 *  changed size the append falls back to the rebuild, which costs space but
 *  keeps the newer data. */
function filterContributorsForExistingZip(
  contributors: readonly ZipExportContributor[],
  existingPaths: Iterable<string>
): readonly ZipExportContributor[] {
  for (const path of existingPaths) {
    if (path.startsWith('sparse/')) {
      return contributors.filter((c) => c.subdir !== 'sparse');
    }
  }
  return contributors;
}

/**
 * Whether the append parser and zip.js agree on the zip's files: both count
 * the same number of file records and both map the same names to the same
 * sizes. The two read names and folders differently (zip.js honours a
 * Unicode Path extra field and the DOS directory attribute), and the
 * identity proof holds only for the entries zip.js read. Equal maps suffice
 * for the append: it skips a session file only when the append parser lists
 * its name with the file's size, and zip.js then lists that name with that
 * size too, so nothing is skipped that zip.js reads differently. Equal names
 * alone do not: two swapped names keep both sets equal while each name has
 * the other entry's size. The map holds `actions/000001.json`, which a
 * `same` identity already found.
 */
function parsersAgree(
  dir: ParsedZipDirectory,
  zipJs: ZipJsFiles | null
): boolean {
  if (zipJs === null || zipJs.fileCount !== dir.fileEntryCount) return false;
  if (zipJs.sizes.size !== dir.entries.size) return false;
  for (const [path, size] of zipJs.sizes) {
    if (dir.entries.get(path) !== size) return false;
  }
  return true;
}

/**
 * Try to append only missing entries to an existing picked zip. Returns the
 * written byte and entry counts on append, or null to fall back to a full
 * rebuild (logging the reason).
 */
async function tryAppendZip(
  handle: FileSystemFileHandle,
  picked: Blob,
  zipJs: ZipJsFiles | null,
  request: CompleteZipRequest
): Promise<{ readonly bytes: number; readonly fileCount: number } | null> {
  const dir = await inspectZipDirectory(picked);
  if (dir.kind === 'fallback') {
    log.info(
      `Completing ${handle.name} via full rebuild (${dir.reason}: ${dir.message})`
    );
    return null;
  }
  if (!parsersAgree(dir, zipJs)) {
    log.info(
      `Completing ${handle.name} via full rebuild (parser-mismatch: zip.js lists ${String(zipJs?.fileCount)} files, the append parser ${dir.fileEntryCount}, or a name or size differs)`
    );
    return null;
  }
  const contributors = filterContributorsForExistingZip(
    request.contributors,
    dir.entries.keys()
  );
  const rebuildEntries = await collectRebuildEntries(
    request.sessionHandle,
    contributors
  );
  const missing: ZipAppendEntry[] = [];
  for (const entry of rebuildEntries) {
    const existingSize = dir.entries.get(entry.path);
    if (existingSize === undefined) {
      missing.push(entry);
    } else if (existingSize !== entry.size) {
      log.info(
        `Completing ${handle.name} via full rebuild (size-mismatch on ${entry.path}: zip=${String(existingSize)}, copy=${entry.size})`
      );
      return null;
    }
  }
  const result = await appendEntriesToZipFile(handle, dir, missing, {
    ...(request.onProgress ? { onProgress: request.onProgress } : {}),
  });
  if (result.kind === 'fallback') {
    if (result.reason === 'stale-file') {
      // The file changed after the identity check: it may now be another
      // recording's zip, and a rebuild would write over it from the old
      // snapshot. Fail instead; the user can complete again.
      throw new Error(
        `${handle.name} changed while completing: ${result.message}`
      );
    }
    log.info(
      `Completing ${handle.name} via full rebuild (${result.reason}: ${result.message})`
    );
    return null;
  }
  log.info(
    `Completed ${handle.name} via in-place append (${result.appended} missing entries, ${result.bytes} bytes, ${result.fileCount} total entries)`
  );
  return { bytes: result.bytes, fileCount: result.fileCount };
}

/** Stream the zip into `handle`, carrying over `old`'s entries. */
async function writeZip(
  handle: FileSystemFileHandle,
  old: Blob | null,
  request: CompleteZipRequest
): Promise<{ readonly bytes: number; readonly fileCount: number }> {
  const options = {
    contributors: request.contributors,
    ...(request.onProgress ? { onProgress: request.onProgress } : {}),
  };
  if (old === null) {
    return streamSessionZipToFile(request.sessionHandle, handle, options);
  }
  // The old zip stays readable while the new one is written: the browser
  // writes into a swap file and replaces the file only at close().
  const budget = DecompressionBudget.forArchive(old.size);
  return withCappedZipEntries(
    old,
    (entries) => {
      const files = entries.filter(isFileEntry);
      const contributors = filterContributorsForExistingZip(
        request.contributors,
        files.map(entryPath)
      );
      return streamSessionZipToFile(request.sessionHandle, handle, {
        ...options,
        contributors,
        carryOver: carriedEntries(files, budget),
      });
    },
    PICKED_ZIP_LIMITS
  );
}

/**
 * The written file as the provider gives it back: its size, and how many
 * file entries its directory lists (null when it does not read as a zip,
 * so its end-of-archive record was not found). Never rejects.
 */
async function readBack(
  handle: FileSystemFileHandle
): Promise<{ size: number | null; entries: number | null }> {
  let file: File;
  try {
    file = await handle.getFile();
  } catch {
    return { size: null, entries: null };
  }
  try {
    const entries = await withCappedZipEntries(
      file,
      (all) => Promise.resolve(all.filter(isFileEntry).length),
      PICKED_ZIP_LIMITS
    );
    return { size: file.size, entries };
  } catch (err) {
    log.warn(`${handle.name} does not read as a zip after the write:`, err);
    return { size: file.size, entries: null };
  }
}

/** The refusal for a picked file that is not this recording's zip, or null
 *  when the file may be written (`same` or `empty`). */
function identityRefusal(
  identity: ZipIdentity,
  fileName: string
): CompleteOutcome | null {
  if (identity === 'other') {
    log.warn(`Refused ${fileName}: it holds another recording's zip`);
    return { kind: 'wrong-file', fileName };
  }
  if (identity === 'unknown') {
    log.warn(
      `Refused ${fileName}: the session has no readable first action to verify it`
    );
    return { kind: 'unknown-identity', fileName };
  }
  if (identity === 'unreadable') {
    log.warn(`Refused ${fileName}: it does not read as a zip`);
    return { kind: 'unreadable-file', fileName };
  }
  return null;
}

/** The rebuild, but only into the file the identity check read: a file
 *  replaced since then may be another recording's zip, which the rebuild
 *  would overwrite from the old snapshot. Throws, writing nothing, then. */
async function rebuildUnchanged(
  handle: FileSystemFileHandle,
  picked: File,
  old: Blob | null,
  request: CompleteZipRequest
): Promise<{ readonly bytes: number; readonly fileCount: number }> {
  const stale = await verifyZipFileSnapshot(handle, {
    fileSize: picked.size,
    fileLastModified: picked.lastModified,
  });
  if (stale !== null) {
    throw new Error(
      `${handle.name} changed while completing: ${stale.message}`
    );
  }
  return writeZip(handle, old, request);
}

/** Append the missing entries in place when the picked zip allows it, else
 *  rebuild the whole zip with `old`'s entries carried over. */
async function appendOrRebuild(
  handle: FileSystemFileHandle,
  picked: File,
  zipJs: ZipJsFiles | null,
  old: Blob | null,
  request: CompleteZipRequest
): Promise<{ readonly bytes: number; readonly fileCount: number }> {
  if (picked.size === 0) {
    log.info(`Completing ${handle.name} via full rebuild (empty target file)`);
    return rebuildUnchanged(handle, picked, old, request);
  }
  return (
    (await tryAppendZip(handle, picked, zipJs, request)) ??
    (await rebuildUnchanged(handle, picked, old, request))
  );
}

/**
 * Complete the recording's zip into `target`. Call it in the user's click:
 * the permission request and the pickers need the gesture. Never rejects.
 */
export async function completeZip(
  target: CompleteTarget,
  asked: CompleteZipRequest
): Promise<CompleteOutcome> {
  const zipOnly = asked.zipOnly ?? [];
  const request: CompleteZipRequest = {
    ...asked,
    contributors: [
      ...asked.contributors.filter(
        ({ subdir }) => !zipOnly.some((kept) => kept.subdir === subdir)
      ),
      ...zipOnly,
    ],
  };
  const resolved = await resolveTarget(target, request);
  if (resolved.kind !== 'handle') return resolved;
  const { handle } = resolved;
  try {
    const picked = await handle.getFile();
    const inspected = await inspectZipIdentity(picked, request.sessionHandle);
    const refused = identityRefusal(inspected.identity, handle.name);
    if (refused !== null) return refused;
    await request.prepare?.();
    // Counted after prepare (which may add session.json) and before the
    // zip is built: a file the folder gains later is in no zip.
    const filesInZip = await countFolderFiles(request.sessionHandle);
    // An empty target (a new file) still gets the old zip's sections when
    // the kept zip can be read.
    const old = picked.size > 0 ? picked : await keptOldZip(request);
    const { bytes, fileCount } = await appendOrRebuild(
      handle,
      picked,
      inspected.zipJs,
      old,
      request
    );
    const back = await readBack(handle);
    return {
      kind: 'written',
      handle,
      fileName: handle.name,
      bytes,
      sizeReadBack: back.size,
      filesInZip,
      verified: bytes > 0 && back.size === bytes && back.entries === fileCount,
      carriedOver: old !== null || zipOnly.length > 0,
    };
  } catch (err) {
    log.error(`Completing the zip into ${handle.name} failed:`, err);
    return { kind: 'failed', message: messageOf(err) };
  }
}
