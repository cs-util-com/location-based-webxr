/**
 * Whether the browser storage has room for what comes next: rewriting a
 * recording's zip, and the next recording. A warning only, never a block:
 * `navigator.storage.estimate()` reports this origin's quota, not the
 * phone's disk, so a shortfall here is a hint, and refusing a Start on it
 * could cost the user a recording that would have fit.
 *
 * @see storage-space.ts.md
 */

import { freeStorageBytes } from 'gps-plus-slam-app-framework/utils/free-storage';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';

const log = createLogger('StorageSpace');

const MB = 1024 * 1024;

/**
 * Disk needed to rewrite a zip of size S into the picked file, as a
 * multiple of S. While the rewrite runs the phone holds the browser copy of
 * the recording (S), the swap file the browser writes the new zip into (S)
 * and the old zip until the swap; the old zip is smaller than S and lives
 * outside the origin's quota, so two copies plus a tenth for the zip's own
 * overhead and the carried entries is the estimate.
 */
export const ZIP_REWRITE_FACTOR = 2.2;

/**
 * What a recording writes per minute, for the space check before Start:
 * images at the default capture rate are most of it. A generous round
 * figure, since the check only warns: a high one warns early, a low one
 * would stay silent on a phone that then fills up mid-walk.
 */
export const RECORDING_BYTES_PER_MINUTE = 30 * MB;

/** The length of recording the check before Start makes room for: a
 *  typical walk, not the longest one. */
export const PLANNED_RECORDING_MINUTES = 20;

/** The room a check found missing. */
export interface SpaceShortfall {
  readonly freeBytes: number;
  readonly neededBytes: number;
}

function shortfall(
  estimate: StorageEstimate | undefined,
  neededBytes: number
): SpaceShortfall | null {
  const freeBytes = freeStorageBytes(estimate);
  if (freeBytes === null || freeBytes >= neededBytes) return null;
  return { freeBytes, neededBytes };
}

/** The bytes a zip rewrite of `zipBytes` needs (see {@link ZIP_REWRITE_FACTOR}). */
export function bytesToRewrite(zipBytes: number): number {
  return Math.ceil(Math.max(0, zipBytes) * ZIP_REWRITE_FACTOR);
}

/**
 * Before a zip of `zipBytes` is rewritten into the picked file: the
 * shortfall, or null when there is room or nothing is known (no usable
 * estimate: silence is the failure of a warning).
 */
export function spaceForCompletion(
  estimate: StorageEstimate | undefined,
  zipBytes: number
): SpaceShortfall | null {
  return shortfall(estimate, bytesToRewrite(zipBytes));
}

/**
 * Before Start: room for the next recording
 * ({@link RECORDING_BYTES_PER_MINUTE} for {@link PLANNED_RECORDING_MINUTES})
 * plus the largest rewrite of an unfinished zip still to come (they are
 * completed one at a time, and each frees its browser copy).
 */
export function spaceBeforeStart(
  estimate: StorageEstimate | undefined,
  unfinishedZipBytes: readonly number[]
): SpaceShortfall | null {
  const largest = unfinishedZipBytes.reduce((a, b) => Math.max(a, b), 0);
  return shortfall(
    estimate,
    bytesToRewrite(largest) +
      RECORDING_BYTES_PER_MINUTE * PLANNED_RECORDING_MINUTES
  );
}

/**
 * Ask the browser to keep this origin's storage when the disk runs low
 * (`navigator.storage.persist()`), so a recording's browser copy is not
 * evicted before its zip is complete. Resolves with the browser's answer,
 * or null without the API or when it fails. Never rejects.
 */
export async function requestPersistentStorage(
  storage: Pick<StorageManager, 'persist'> | undefined
): Promise<boolean | null> {
  if (typeof storage?.persist !== 'function') return null;
  try {
    const granted = await storage.persist();
    if (!granted) log.info('The browser did not make this storage persistent');
    return granted;
  } catch (err) {
    log.warn('Asking for persistent storage failed:', err);
    return null;
  }
}
