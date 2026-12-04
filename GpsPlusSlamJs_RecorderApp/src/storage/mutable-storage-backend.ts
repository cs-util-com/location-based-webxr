/**
 * A storage backend that forwards to the real one until it is muted, and
 * from then on writes nothing, like the framework's `NullStorageBackend`.
 *
 * The app has one live store for every recording. The e2e harness records
 * without AR on that same store and has no recording folder; it mutes the
 * store's writes first, so a recording without AR writes nothing and no
 * write fails. Muting cannot be undone: a page that muted its writes never
 * records for real.
 *
 * Sidecar: `mutable-storage-backend.ts.md`.
 */

import { NullStorageBackend } from 'gps-plus-slam-app-framework/storage/null-storage-backend';
import type { StorageBackend } from 'gps-plus-slam-app-framework/storage/storage-backend';

export interface MutableStorageBackend extends StorageBackend {
  /** Write nothing from now on. */
  mute(): void;
}

export function createMutableStorageBackend(
  inner: StorageBackend
): MutableStorageBackend {
  let target: StorageBackend = inner;
  return {
    createSession: (timestamp, contextTag) =>
      target.createSession(timestamp, contextTag),
    listSessions: () => target.listSessions(),
    writeAction: (action, index) => target.writeAction(action, index),
    writeFrame: (blob, index) => target.writeFrame(blob, index),
    writeSessionMetadata: (metadata) => target.writeSessionMetadata(metadata),
    mute() {
      target = new NullStorageBackend();
    },
  };
}
