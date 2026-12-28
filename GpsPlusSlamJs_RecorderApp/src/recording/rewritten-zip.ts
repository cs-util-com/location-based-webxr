/**
 * Whether a zip that was written to a second time still holds a recording,
 * byte for byte. A page that dies in or after that write leaves a zip nobody
 * read back, and its names and sizes say nothing about its bytes. What the
 * browser still has of the recording says it: the folder, and what was kept
 * of the zip before the write.
 *
 * @see rewritten-zip.ts.md
 */

import type { FileEntry } from '@zip.js/zip.js';
import {
  DecompressionBudget,
  readZipEntryBlob,
} from 'gps-plus-slam-app-framework/storage';
import {
  listDirectoryFiles,
  type ZipExportContributor,
} from 'gps-plus-slam-app-framework/storage/zip-export';
import { withCappedZipEntries } from 'gps-plus-slam-app-framework/storage/zip-reader';
import { crc32 } from 'gps-plus-slam-app-framework/utils/crc32';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import { sameArrays } from '../storage/same-bytes';
import type { KeptZipOnly } from '../storage/zip-only-entries';
import { entryPath, isFileEntry, PICKED_ZIP_LIMITS } from './complete-zip';
import { ABORTED, unlessAborted } from './match-picked-zips';

const log = createLogger('RewrittenZip');

/** The zip on the phone, for a look at all of it. */
export interface ZipToCompare {
  readonly file: () => Promise<Blob>;
  readonly signal?: AbortSignal;
  /** Called at the start and after each file, so that a caller can tell a
   *  slow comparison from one that hangs. */
  readonly onStep?: () => void;
}

export type RewrittenZipFault =
  /** A file is missing or has another byte, or the zip cannot be read. */
  | 'zip-differs'
  /** What only the old zip had cannot be read back from the browser, so nobody
   *  can say what this one lacks. */
  | 'zip-only-unreadable'
  /** The comparison was stopped, or there was no zip to compare. */
  | 'not-compared';

const ACTION_PATH = /^actions\/\d+\.json$/;

/** A zip's mark before each entry, and the length of the fixed part there. */
const LOCAL_HEADER = 0x04034b50;
const LOCAL_HEADER_BYTES = 30;
/** Files compared at the same time: most of the time is waiting for reads. */
const AT_ONCE = 8;

/**
 * The bytes of `entry` in `zip`, or null when they are not where its directory
 * says. The recorder stores its files without packing them, so they are read
 * straight from the zip: through the streams of zip.js the comparison takes
 * several times as long.
 */
async function entryBytes(
  zip: Blob,
  entry: FileEntry,
  budget: DecompressionBudget
): Promise<Uint8Array | null> {
  if (entry.compressionMethod !== 0 || entry.encrypted) {
    const blob = await readZipEntryBlob(
      entry,
      budget,
      'application/octet-stream'
    );
    return new Uint8Array(await blob.arrayBuffer());
  }
  const { offset, rawFilename, uncompressedSize } = entry;
  // Other programs read a stored file by this one.
  if (entry.compressedSize !== uncompressedSize) return null;
  const nameFrom = offset + LOCAL_HEADER_BYTES;
  const head = new Uint8Array(
    await zip.slice(offset, nameFrom + rawFilename.length).arrayBuffer()
  );
  if (head.length !== LOCAL_HEADER_BYTES + rawFilename.length) return null;
  const view = new DataView(head.buffer);
  const isEntry =
    view.getUint32(0, true) === LOCAL_HEADER &&
    view.getUint16(8, true) === 0 &&
    view.getUint16(26, true) === rawFilename.length &&
    sameArrays(head.subarray(LOCAL_HEADER_BYTES), rawFilename);
  if (!isEntry) return null;
  const from = nameFrom + rawFilename.length + view.getUint16(28, true);
  return new Uint8Array(
    await zip.slice(from, from + uncompressedSize).arrayBuffer()
  );
}

/** Whether `entry` is `own`, with the checksum every reader goes by. */
async function holds(
  zip: Blob,
  entry: FileEntry | undefined,
  own: Blob,
  budget: DecompressionBudget
): Promise<boolean> {
  if (entry?.uncompressedSize !== own.size) return false;
  const bytes = new Uint8Array(await own.arrayBuffer());
  if (crc32(bytes) !== entry.signature) return false;
  const inZip = await entryBytes(zip, entry, budget);
  return inZip !== null && sameArrays(inZip, bytes);
}

interface OwnFile {
  readonly path: string;
  readonly read: () => Promise<Blob>;
}

/** Every file the zip has to hold. */
async function ownFiles(
  session: FileSystemDirectoryHandle,
  parts: readonly ZipExportContributor[]
): Promise<OwnFile[]> {
  const out: OwnFile[] = (await listDirectoryFiles(session)).map(
    ({ dirHandle, name, relativePath }) => ({
      path: relativePath,
      read: async () => (await dirHandle.getFileHandle(name)).getFile(),
    })
  );
  for (const { subdir, contribute } of parts) {
    await contribute((path, blob) => {
      out.push({
        path: `${subdir}/${path}`,
        read: () => Promise.resolve(blob),
      });
      return Promise.resolve();
    });
  }
  return out;
}

async function compare(
  session: FileSystemDirectoryHandle,
  kept: Extract<KeptZipOnly, { kind: 'kept' }>,
  { file, signal, onStep }: ZipToCompare,
  mayMissEndMarker: boolean
): Promise<RewrittenZipFault | null> {
  onStep?.();
  const zip = await file();
  return withCappedZipEntries(
    zip,
    async (entries) => {
      const budget = DecompressionBudget.forArchive(zip.size);
      const byPath = new Map<string, FileEntry>();
      for (const entry of entries.filter(isFileEntry)) {
        // Programs differ in which of two entries of one name they read.
        if (byPath.has(entryPath(entry))) return 'zip-differs';
        byPath.set(entryPath(entry), entry);
      }
      const own = await ownFiles(session, kept.parts);
      if (mayMissEndMarker) {
        const marker = own.findIndex(
          ({ path }) => ACTION_PATH.test(path) && !byPath.has(path)
        );
        if (marker >= 0) own.splice(marker, 1);
      }
      let differs = false;
      const next = own.values();
      const worker = async (): Promise<void> => {
        for (const { path, read } of next) {
          if (differs) return;
          signal?.throwIfAborted();
          if (!(await holds(zip, byPath.get(path), await read(), budget))) {
            log.warn(`The zip does not hold ${path} as the browser does`);
            differs = true;
          }
          onStep?.();
        }
      };
      await Promise.all(Array.from({ length: AT_ONCE }, worker));
      return differs ? 'zip-differs' : null;
    },
    PICKED_ZIP_LIMITS
  );
}

/**
 * Why `zip` does not prove that the browser copy of a recording may go, or
 * null when it holds every file of `session` and all that was `kept`, byte for
 * byte. `mayMissEndMarker`: one action may be missing, the bare end marker
 * that the match by names left out. Never rejects.
 */
export async function rewrittenZipFault(
  session: FileSystemDirectoryHandle,
  kept: Exclude<KeptZipOnly, { kind: 'none' }>,
  zip: ZipToCompare | undefined,
  mayMissEndMarker: boolean
): Promise<RewrittenZipFault | null> {
  if (kept.kind === 'unreadable') return 'zip-only-unreadable';
  if (zip === undefined) return 'not-compared';
  try {
    const fault = await unlessAborted(
      compare(session, kept, zip, mayMissEndMarker),
      zip.signal
    );
    return fault === ABORTED ? 'not-compared' : fault;
  } catch (err) {
    if (zip.signal?.aborted === true) return 'not-compared';
    log.warn('The zip cannot be compared with the browser copy:', err);
    return 'zip-differs';
  }
}
