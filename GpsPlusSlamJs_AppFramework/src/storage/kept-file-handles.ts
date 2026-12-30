/**
 * File handles kept across reloads in the browser's database, each under a key
 * of the caller's. A handle is no JSON, so it fits neither a list file nor a
 * Redux store.
 *
 * @see kept-file-handles.ts.md
 */

import type { KeyValueStore } from './key-value-db.js';
import type { WritableFileHandle } from './save-target.js';
import { createLogger } from '../utils/logger.js';

const log = createLogger('KeptFileHandles');

/** The kept handles. Never rejects: a store that fails only means that the
 *  file is picked again. */
export interface KeptFileHandles {
  remember(key: string, handle: FileSystemFileHandle): Promise<void>;
  /** The kept handle, or null (none, a failed store, or a stored value
   *  that is not a file handle). */
  recall(key: string): Promise<WritableFileHandle | null>;
  forget(key: string): Promise<void>;
}

/** Whether a stored value is a file handle (structural: a stored handle
 *  comes back as one, anything else is not trusted). */
function isFileHandle(value: unknown): value is WritableFileHandle {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as { kind?: unknown; name?: unknown; getFile?: unknown };
  return (
    v.kind === 'file' &&
    typeof v.name === 'string' &&
    typeof v.getFile === 'function'
  );
}

/** Handles over `store` (null: nothing is kept, every recall is null). */
export function createKeptFileHandles(
  store: KeyValueStore | null
): KeptFileHandles {
  return {
    remember: async (key, handle) => {
      try {
        await store?.put(key, handle);
      } catch (err) {
        log.warn(`Could not keep the file handle of ${key}:`, err);
      }
    },
    recall: async (key) => {
      try {
        const value = await store?.get(key);
        return isFileHandle(value) ? value : null;
      } catch (err) {
        log.warn(`Could not read the file handle of ${key}:`, err);
        return null;
      }
    },
    forget: async (key) => {
      try {
        await store?.delete(key);
      } catch (err) {
        log.warn(`Could not forget the file handle of ${key}:`, err);
      }
    },
  };
}
