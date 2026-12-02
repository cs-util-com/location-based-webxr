/**
 * Shared helpers for parsing reference-point JSON files out of session ZIPs.
 *
 * Used by `ref-point-recovery.ts` (produces full `RefPointDefinition`s to
 * rebuild OPFS state after a browser data clear) and `ref-point-loader.ts`.
 * A second caller, `ref-point-importer.ts`, was deleted 2026-09-04 (no
 * production callers); the helper stays because two callers remain.
 *
 * The flows previously open-coded the same `entries.forEach` /
 * parse / validate / try-catch loop. Centralising it here keeps the error-
 * reporting format and zip-reader lifecycle consistent across callers.
 */

import { DEFAULT_ARCHIVE_LIMITS } from 'gps-plus-slam-app-framework/storage/archive-limits';
import {
  ArchiveLimitError,
  DecompressionBudget,
  readZipEntryText,
} from 'gps-plus-slam-app-framework/storage';
import {
  RECORDING_DIRECTORY_LIMITS,
  withCappedZipEntries,
} from 'gps-plus-slam-app-framework/storage/zip-reader';
import type { RefPointDefinition } from './ref-point-loader';

/** Case-insensitive `.zip` file-name check. */
export function isZipFileName(name: string): boolean {
  return name.toLowerCase().endsWith('.zip');
}

/**
 * Recognize ref-point JSON entries inside a session ZIP.
 * Expected path: `refPoints/{id}.json` (anything else is skipped).
 *
 * Module-private: only `extractRefPointEntriesFromZip` (below) consumes it.
 */
function isRefPointEntry(entryPath: string): boolean {
  return (
    entryPath.startsWith('refPoints/') &&
    entryPath.endsWith('.json') &&
    entryPath !== 'refPoints/'
  );
}

/**
 * Base shape check for `RefPointDefinition`: validates `id`/`name`/
 * `createdAt`/`observations[]` exist with the right primitive types.
 *
 * Does **not** validate observation contents — callers that need stricter
 * checks (e.g. the on-disk loader requires every observation to have a
 * valid `arPose` and `gpsPoint`) should layer their own predicate on top.
 */
export function isRefPointDefinitionShape(
  value: unknown
): value is RefPointDefinition {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.id === 'string' &&
    typeof obj.name === 'string' &&
    typeof obj.createdAt === 'number' &&
    Array.isArray(obj.observations)
  );
}

/**
 * Walk every ref-point JSON entry inside `zipBlob`, validate it via
 * `validate`, then transform it via `toItem`. Per-entry parse/validation
 * failures and IO errors are collected into `errors` (one string per failure
 * in the form `"${zipFileName}/${entryName}: <reason>"`) so the caller can
 * keep going even when individual files are malformed.
 *
 * `toItem` may return `null` to silently drop a definition without raising
 * an error (e.g. the importer drops definitions with no observations).
 *
 * The zip may be any file in the user's folder, so it is read under the
 * archive caps (`withCappedZipEntries`, which closes its reader on every
 * path; the directory under `RECORDING_DIRECTORY_LIMITS`, as a recording's
 * zip holds an entry per action and per image): a directory past them rejects the whole call with
 * `ArchiveLimitError`; an entry inflating past `maxTextEntryBytes` is one
 * more entry error, and one passing the archive's `DecompressionBudget` is
 * the last: the loop stops there.
 */
export async function extractRefPointEntriesFromZip<T>(
  zipBlob: Blob,
  zipFileName: string,
  validate: (value: unknown) => value is RefPointDefinition,
  toItem: (def: RefPointDefinition) => T | null
): Promise<{ items: T[]; errors: string[] }> {
  const items: T[] = [];
  const errors: string[] = [];

  await withCappedZipEntries(
    zipBlob,
    async (entries) => {
      const budget = DecompressionBudget.forArchive(zipBlob.size);
      for (const entry of entries) {
        if (entry.directory) continue;
        if (!isRefPointEntry(entry.filename)) continue;

        try {
          const jsonText = await readZipEntryText(
            entry,
            budget,
            DEFAULT_ARCHIVE_LIMITS.maxTextEntryBytes
          );

          let parsed: unknown;
          try {
            parsed = JSON.parse(jsonText);
          } catch (parseErr) {
            errors.push(
              `${zipFileName}/${entry.filename}: Invalid JSON - ${(parseErr as Error).message}`
            );
            continue;
          }

          if (!validate(parsed)) {
            errors.push(
              `${zipFileName}/${entry.filename}: Invalid ref point schema`
            );
            continue;
          }

          const mapped = toItem(parsed);
          if (mapped !== null) {
            items.push(mapped);
          }
        } catch (entryErr) {
          errors.push(
            `${zipFileName}/${entry.filename}: ${(entryErr as Error).message}`
          );
          // Past the archive's total: only an entry smaller than the unspent
          // remainder (under one chunk) could still read, so stop rather than
          // let a crafted zip drive one more inflate and one more error per
          // remaining entry.
          if (
            entryErr instanceof ArchiveLimitError &&
            entryErr.kind === 'total-bytes'
          ) {
            break;
          }
        }
      }
    },
    RECORDING_DIRECTORY_LIMITS
  );

  return { items, errors };
}
