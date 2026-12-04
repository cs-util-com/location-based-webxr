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
 * Disk needed to rewrite a zip of size S into the picked file when the old
 * zip's size is not known, as a multiple of S. While the rewrite runs the
 * disk holds the browser copy of the recording (S), the swap file the
 * browser writes the new zip into (S), and the old zip until the swap (up
 * to S when it missed only the last sync window), plus a fifth for zip
 * headers and carried entries.
 */
export const ZIP_REWRITE_FACTOR = 3.2;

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

/** One pending rewrite or append: either browser-copy bytes alone or with a known old zip size. */
type PendingRewriteSize =
  | number
  | {
      readonly browserBytes: number;
      readonly oldZipBytes?: number;
      readonly mode?: 'append' | 'rewrite';
    };

/**
 * The bytes an in-place zip append needs when `oldZipBytes` is known: the
 * existing zip plus the browser's swap copy of it plus the appended missing
 * bytes (about 2x the zip's size instead of ~3x for a full rebuild).
 */
export function bytesToAppend(
  browserBytes: number,
  oldZipBytes: number
): number {
  const copy = Math.max(0, Number.isFinite(browserBytes) ? browserBytes : 0);
  const oldZip = Math.max(0, Number.isFinite(oldZipBytes) ? oldZipBytes : 0);
  return Math.ceil(oldZip * 2 + Math.max(0, copy - oldZip));
}

/**
 * The bytes a zip rewrite of `zipBytes` needs. When `oldZipBytes` is known,
 * the peak is browser copy + new zip + old zip size (without a separate
 * header-overhead allowance on the new swap file, which is small against the
 * planned recording budget); otherwise {@link ZIP_REWRITE_FACTOR} covers an
 * old zip as large as the new one plus headers and carried entries.
 */
export function bytesToRewrite(zipBytes: number, oldZipBytes?: number): number {
  const copy = Math.max(0, Number.isFinite(zipBytes) ? zipBytes : 0);
  if (
    oldZipBytes !== undefined &&
    Number.isFinite(oldZipBytes) &&
    oldZipBytes >= 0
  ) {
    return Math.ceil(copy * 2 + oldZipBytes);
  }
  return Math.ceil(copy * ZIP_REWRITE_FACTOR);
}

/**
 * Before a zip of `zipBytes` is rewritten into the picked file: the
 * shortfall, or null when there is room or nothing is known (no usable
 * estimate: silence is the failure of a warning).
 */
export function spaceForCompletion(
  estimate: StorageEstimate | undefined,
  zipBytes: number,
  oldZipBytes?: number
): SpaceShortfall | null {
  return shortfall(estimate, bytesToRewrite(zipBytes, oldZipBytes));
}

/**
 * Before Start: room for the next recording
 * ({@link RECORDING_BYTES_PER_MINUTE} for {@link PLANNED_RECORDING_MINUTES})
 * plus the largest rewrite of an unfinished zip still to come (they are
 * completed one at a time, and each frees its browser copy).
 */
export function spaceBeforeStart(
  estimate: StorageEstimate | undefined,
  unfinishedZipBytes: readonly PendingRewriteSize[]
): SpaceShortfall | null {
  const largest = unfinishedZipBytes.reduce<number>((max, item) => {
    let need: number;
    if (typeof item === 'number') {
      need = bytesToRewrite(item);
    } else if (item.mode === 'append' && item.oldZipBytes !== undefined) {
      need = bytesToAppend(item.browserBytes, item.oldZipBytes);
    } else {
      need = bytesToRewrite(item.browserBytes, item.oldZipBytes);
    }
    return Math.max(max, need);
  }, 0);
  return shortfall(
    estimate,
    largest + RECORDING_BYTES_PER_MINUTE * PLANNED_RECORDING_MINUTES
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
