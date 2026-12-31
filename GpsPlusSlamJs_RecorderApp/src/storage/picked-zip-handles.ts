/**
 * The handle of the zip file the user picked for each recording, kept
 * across reloads. Completing an unfinished zip asks the browser again for
 * write access to this exact file before it opens any picker.
 *
 * @see picked-zip-handles.ts.md
 */

import { indexedDbKeyValueStore } from 'gps-plus-slam-app-framework/storage/key-value-db';
import {
  createKeptFileHandles,
  type KeptFileHandles,
} from 'gps-plus-slam-app-framework/storage/kept-file-handles';

/** By the recording's `sessionLockKey` (its scenario and session name: a
 *  session name alone may repeat across scenarios). */
export type PickedZipHandles = KeptFileHandles;

/** The app's handles, in this origin's IndexedDB (opened on first use). */
export const pickedZipHandles: PickedZipHandles = createKeptFileHandles(
  indexedDbKeyValueStore(
    globalThis.indexedDB,
    'gps-plus-slam-recorder-picked-zips',
    'handles'
  )
);
