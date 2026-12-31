/**
 * The file a person chose for a scan, for the page that makes a splat of it:
 * where the copy of the zip is missing, that page can open the file again
 * without a file dialog.
 *
 * @see scan-file-handles.ts.md
 */

import {
  createKeptFileHandles,
  type KeptFileHandles,
} from './kept-file-handles.js';
import { indexedDbKeyValueStore, type KeyValueStore } from './key-value-db.js';

/** The handles over `store`, by the scan's id. Only the newest one is kept.
 *  Never rejects. */
export function createScanFileHandles(
  store: KeyValueStore | null
): KeptFileHandles {
  const kept = createKeptFileHandles(store);
  return {
    ...kept,
    async remember(id, handle) {
      const older = await (store?.keys() ?? Promise.resolve([])).catch(
        (): string[] => []
      );
      await kept.remember(id, handle);
      for (const key of older) if (key !== id) await kept.forget(key);
    },
  };
}

/** The ones both pages share, in this origin's IndexedDB. */
export const scanFileHandles = (): KeptFileHandles =>
  createScanFileHandles(
    indexedDbKeyValueStore(globalThis.indexedDB, 'splat-handover', 'files')
  );
