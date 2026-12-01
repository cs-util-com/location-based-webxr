/**
 * The handle of the zip file the user picked for each recording, kept
 * across reloads in IndexedDB (a file handle is no JSON, so it cannot sit
 * in the recordings list file or the Redux store). Completing an
 * unfinished zip asks the browser again for write access to this exact
 * file before it opens any picker.
 *
 * @see picked-zip-handles.ts.md
 */

import {
  indexedDbKeyValueStore,
  type KeyValueStore,
} from 'gps-plus-slam-app-framework/storage/key-value-db';
import type { WritableFileHandle } from 'gps-plus-slam-app-framework/storage/save-target';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';

const log = createLogger('PickedZipHandles');

const DB_NAME = 'gps-plus-slam-recorder-picked-zips';
const STORE_NAME = 'handles';

/** The kept handles, by the recording's `sessionLockKey` (its scenario and
 *  session name: a session name alone may repeat across scenarios). Never
 *  rejects: a store that fails only means the zip is picked again. */
export interface PickedZipHandles {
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
export function createPickedZipHandles(
  store: KeyValueStore | null
): PickedZipHandles {
  return {
    remember: async (key, handle) => {
      try {
        await store?.put(key, handle);
      } catch (err) {
        log.warn(`Could not keep the zip handle of ${key}:`, err);
      }
    },
    recall: async (key) => {
      try {
        const value = await store?.get(key);
        return isFileHandle(value) ? value : null;
      } catch (err) {
        log.warn(`Could not read the zip handle of ${key}:`, err);
        return null;
      }
    },
    forget: async (key) => {
      try {
        await store?.delete(key);
      } catch (err) {
        log.warn(`Could not forget the zip handle of ${key}:`, err);
      }
    },
  };
}

/** The app's handles, in this origin's IndexedDB (opened on first use). */
export const pickedZipHandles: PickedZipHandles = createPickedZipHandles(
  indexedDbKeyValueStore(globalThis.indexedDB, DB_NAME, STORE_NAME)
);
