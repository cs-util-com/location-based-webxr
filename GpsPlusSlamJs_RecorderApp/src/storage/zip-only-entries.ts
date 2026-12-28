/**
 * What only the zip of a recording has: the QR anchors, the point model of the
 * live scan and the recording's log. They come from the memory of the page
 * that recorded, so the browser copy of the recording lacks them. Before a
 * finished zip is written to again they are kept in the browser too, beside
 * the recording's folder; a completion from the browser copy takes them over.
 *
 * They go with the recording's folder (`deleteSessionFolder`), never earlier.
 *
 * @see zip-only-entries.ts.md
 */

import { BlobReader, BlobWriter, ZipWriter } from '@zip.js/zip.js';
import {
  DecompressionBudget,
  readZipEntryBlob,
} from 'gps-plus-slam-app-framework/storage';
import { writeFileOrAbort } from 'gps-plus-slam-app-framework/storage/write-file-or-abort';
import type { ZipExportContributor } from 'gps-plus-slam-app-framework/storage/zip-export';
import {
  RECORDING_DIRECTORY_LIMITS,
  withCappedZipEntries,
} from 'gps-plus-slam-app-framework/storage/zip-reader';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import { sameBytes } from './same-bytes';
import {
  openSessionFolder,
  openZipOnlyFile,
  removeZipOnlyFile,
  type SessionFolderRef,
} from './session-folders';

const log = createLogger('ZipOnlyEntries');

/** The folders of the zip that no rebuild from the browser copy gives back.
 *  `sparse/` can be calculated again, but only a poorer one. */
const ZIP_ONLY_FOLDERS = ['qr', 'sparse', 'diagnostics'];

interface ZipOnlyEntry {
  readonly folder: string;
  /** The path within `folder`. */
  readonly path: string;
  readonly blob: Blob;
}

/** What the browser has beside a recording's folder. */
export type KeptZipOnly =
  /** Nothing: the recording's zip was never about to be written again. */
  | { readonly kind: 'none' }
  /** As parts of a new zip; none when the zip had nothing of its own. */
  | { readonly kind: 'kept'; readonly parts: readonly ZipExportContributor[] }
  /** Something was kept and cannot be read, so nobody can say what a zip
   *  without it lacks. */
  | { readonly kind: 'unreadable' };

/** The entries of `zip` in those folders, read whole. */
function readEntries(zip: Blob): Promise<ZipOnlyEntry[]> {
  return withCappedZipEntries(
    zip,
    async (entries) => {
      const budget = DecompressionBudget.forArchive(zip.size);
      const out: ZipOnlyEntry[] = [];
      for (const entry of entries) {
        const [folder = '', ...rest] = entry.filename.split('/');
        if (entry.directory || !ZIP_ONLY_FOLDERS.includes(folder)) continue;
        out.push({
          folder,
          path: rest.join('/'),
          blob: await readZipEntryBlob(
            entry,
            budget,
            'application/octet-stream'
          ),
        });
      }
      return out;
    },
    RECORDING_DIRECTORY_LIMITS
  );
}

/** Whether both lists have the same entries, byte for byte. */
async function sameEntries(
  a: readonly ZipOnlyEntry[],
  b: readonly ZipOnlyEntry[]
): Promise<boolean> {
  if (a.length !== b.length) return false;
  for (const [i, { folder, path, blob }] of a.entries()) {
    const other = b[i];
    if (other?.folder !== folder || other.path !== path) return false;
    if (!(await sameBytes(blob, other.blob))) return false;
  }
  return true;
}

/**
 * Keeps those entries of `zip` for the recording `ref`, and reads them back.
 * Rejects when they are not all kept; nothing half written stays then.
 *
 * The file is made even when `zip` has none of them: that it is there tells
 * the release that this zip may have been written to again.
 */
export async function keepZipOnlyEntries(
  appDir: FileSystemDirectoryHandle,
  ref: SessionFolderRef,
  zip: Blob
): Promise<void> {
  const entries = await readEntries(zip);
  const writer = new ZipWriter(new BlobWriter('application/zip'), { level: 0 });
  for (const { folder, path, blob } of entries) {
    await writer.add(`${folder}/${path}`, new BlobReader(blob));
  }
  const kept = await writer.close();
  try {
    // Without the folder nothing would ever remove the file beside it.
    const folder = await openSessionFolder(appDir, ref);
    const handle =
      folder && (await openZipOnlyFile(appDir, ref, { create: true }));
    if (handle === null) throw new Error('the recording has no folder');
    await writeFileOrAbort(handle, kept);
    const back = await readEntries(await handle.getFile());
    if (!(await sameEntries(back, entries))) {
      throw new Error('they read back differently');
    }
  } catch (err) {
    await removeZipOnlyFile(appDir, ref).catch(() => {});
    throw err;
  }
}

/** The kept entries of the recording `ref`, and whether there are any. Never
 *  rejects. */
export async function keptZipOnlyEntries(
  appDir: FileSystemDirectoryHandle,
  ref: SessionFolderRef
): Promise<KeptZipOnly> {
  try {
    const handle = await openZipOnlyFile(appDir, ref);
    if (handle === null) return { kind: 'none' };
    const entries = await readEntries(await handle.getFile());
    const folders = [...new Set(entries.map((e) => e.folder))];
    const parts = folders.map((subdir): ZipExportContributor => ({
      subdir,
      contribute: async (addFile) => {
        const own = entries.filter((e) => e.folder === subdir);
        for (const { path, blob } of own) await addFile(path, blob);
        return own.length;
      },
    }));
    return { kind: 'kept', parts };
  } catch (err) {
    log.warn(
      `What only the zip of ${ref.sessionName} had cannot be read:`,
      err
    );
    return { kind: 'unreadable' };
  }
}
