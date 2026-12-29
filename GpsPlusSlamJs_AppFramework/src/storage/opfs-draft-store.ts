/**
 * A flat, key-addressed file store in one OPFS directory.
 *
 * WHY THIS EXISTS SEPARATELY FROM `opfs-storage.ts`. That module is
 * recording-session shaped - sessions, actions, frames, a metadata schema.
 * What an authoring draft needs is a namespace and a handful of named
 * files, appended one at a time, which is a different thing wearing the
 * same API.
 *
 * WHY KEYS ARE ESCAPED RATHER THAN NESTED, and why the escaping is
 * imported rather than written again: creating nested directories from a
 * caller-supplied string is how a `..` segment becomes a traversal. That
 * reasoning, and its inverse for listing, already exist for the OSM tile
 * store; sharing them means one escaping contract rather than two that can
 * drift (see `opfs-file-names.ts`).
 *
 * A WRITE OR A REMOVAL NEVER THROWS. A draft is a safety net: a store that
 * throws would turn "your work is also saved" into "your tap failed", which
 * is worse than no net at all. `put` reports whether it persisted so a
 * caller can say so once; a removal reports nothing.
 *
 * A READ THAT FAILS REJECTS. Only a file that is not there reads as
 * undefined: a caller that took "could not read it" for "there is none"
 * would write over work nobody has seen.
 *
 * `CheckedDraftFileStore` adds a read and a listing that say "failed" as an
 * answer, for a caller that would rather not catch.
 */

import { createLogger } from '../utils/logger.js';
import { fileNameFor, keyForFileName } from './opfs-file-names.js';
import {
  writeFileOrAbort,
  type WritableFileData,
} from './write-file-or-abort.js';

const log = createLogger('OpfsDraftStore');

/** The subdirectory of the app's OPFS root that drafts live in. */
export const DRAFT_STORE_DIR = 'drafts';

export interface DraftFileStore {
  /** Write one file. `false` means it did not persist - the caller's work
   *  is still in memory and must carry on regardless. */
  put(key: string, data: WritableFileData): Promise<boolean>;
  /** One file's text; undefined when there is none. Rejects when it is
   *  there and cannot be read. */
  getText(key: string): Promise<string | undefined>;
  /** One file's bytes, by the same rule. */
  getBlob(key: string): Promise<Blob | undefined>;
  /** Every key this store holds, in no particular order. Rejects when the
   *  directory cannot be listed. */
  keys(): Promise<readonly string[]>;
  /**
   * Delete ONE key, if it is there.
   *
   * Exists so a caller can throw away exactly what it is rejecting.
   * Emptying the namespace instead would force "delete everything, then
   * write back what should have stayed" - and the gap between those two
   * is a window in which the surviving work exists only in memory.
   *
   * Never throws and never reports: a key that was not there is already in
   * the state the caller wanted, and a caller deleting a list of ids should
   * not have to know which of them ever reached disk.
   */
  remove(key: string): Promise<void>;
}

/** The store with a read and a listing that answer "could not be read"
 *  instead of rejecting. Every store opened here is one. */
export interface CheckedDraftFileStore extends DraftFileStore {
  /**
   * One file, or why there is none. `absent` only when the browser says so
   * (`NotFoundError`); any other trouble is `failed`, and the file may well
   * be there. The file's bytes are read later, by the caller, and that read
   * can still reject.
   */
  read(key: string): Promise<File | 'absent' | 'failed'>;
  /** Every key, or undefined when the listing failed, also half-way. */
  listKeys(): Promise<readonly string[] | undefined>;
}

/**
 * Open (creating if needed) one namespace's directory under `root`.
 *
 * The namespace is escaped into a single directory name for the same
 * reason keys are: it comes from a URL the creator pasted.
 *
 * Returns `undefined` when OPFS is unavailable or refuses - a browser
 * without it, a quota wall, a context where storage is blocked. Callers
 * treat that as "no persistence", never as an error.
 */
export async function openDraftNamespace(
  root: FileSystemDirectoryHandle,
  namespace: string
): Promise<CheckedDraftFileStore | undefined> {
  try {
    const drafts = await root.getDirectoryHandle(DRAFT_STORE_DIR, {
      create: true,
    });
    const directory = await drafts.getDirectoryHandle(
      encodeURIComponent(namespace),
      { create: true }
    );
    return createDraftFileStore(directory);
  } catch (err) {
    log.warn('draft storage unavailable:', err);
    return undefined;
  }
}

/**
 * The store over an already-resolved directory. Exported so the tests can
 * pass a fake handle and stay in node, as the OSM store's do.
 */
export function createDraftFileStore(
  directory: FileSystemDirectoryHandle
): CheckedDraftFileStore {
  return {
    async put(key, data) {
      try {
        const handle = await directory.getFileHandle(fileNameFor(key), {
          create: true,
        });
        // NOT a hand-rolled createWritable/write/close: `close()` is what
        // COMMITS, so closing on a failure path swaps a TRUNCATED file over
        // a good one. For a draft that means a placement that reads back
        // corrupt - worse than one that was never written.
        await writeFileOrAbort(handle, data);
        return true;
      } catch (err) {
        log.warn('draft write failed:', err);
        return false;
      }
    },
    async getText(key) {
      return (await readFile(directory, key))?.text();
    },
    getBlob: (key) => readFile(directory, key),
    async read(key) {
      try {
        return (await readFile(directory, key)) ?? 'absent';
      } catch (err) {
        log.warn('draft read failed:', err);
        return 'failed';
      }
    },
    keys: () => listDirectory(directory),
    async listKeys() {
      try {
        return await listDirectory(directory);
      } catch (err) {
        log.warn('draft listing failed:', err);
        return undefined;
      }
    },
    async remove(key) {
      // `removeEntry` rejects with NotFoundError for a key that is not
      // there, which is not a failure for this contract.
      await directory.removeEntry(fileNameFor(key)).catch((err: unknown) => {
        if (!isNotFound(err)) log.warn('draft remove failed:', err);
      });
    },
  };
}

/** The file is not there: for a draft the normal state, never an error. */
const isNotFound = (err: unknown): boolean =>
  (err as { name?: string } | undefined)?.name === 'NotFoundError';

/** Every key a directory lists. Rejects when the listing breaks off. */
async function listDirectory(
  directory: FileSystemDirectoryHandle
): Promise<readonly string[]> {
  const keys: string[] = [];
  for await (const name of directory.keys()) {
    const key = keyForFileName(name);
    if (key !== undefined) keys.push(key);
  }
  return keys;
}

async function readFile(
  directory: FileSystemDirectoryHandle,
  key: string
): Promise<File | undefined> {
  try {
    const handle = await directory.getFileHandle(fileNameFor(key));
    return await handle.getFile();
  } catch (err) {
    if (isNotFound(err)) return undefined;
    throw err;
  }
}
