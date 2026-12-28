/**
 * Reads the test zip from disk and says whether it is the whole old file,
 * the whole new file, broken, or gone.
 *
 * @see zip-check-verdict.ts.md
 */

import { Uint8ArrayWriter } from '@zip.js/zip.js';
import { inspectZipDirectory } from 'gps-plus-slam-app-framework/storage/zip-append';
import {
  RECORDING_DIRECTORY_LIMITS,
  withCappedZipEntries,
  type Entry,
} from 'gps-plus-slam-app-framework/storage/zip-reader';
import { crc32 } from 'gps-plus-slam-app-framework/utils/crc32';
import { MB, type ExpectedEntry } from './zip-check-blocks';

export type Verdict =
  | { readonly kind: 'old-whole' }
  | { readonly kind: 'new-whole'; readonly bytes: number }
  | { readonly kind: 'broken'; readonly problems: readonly string[] }
  | { readonly kind: 'gone'; readonly reason: string };

export interface ExpectedFile {
  /** Every entry the file held before the write. */
  readonly old: readonly ExpectedEntry[];
  /** Its size before the write. */
  readonly oldBytes: number;
  /** The entry the write was adding. */
  readonly added: ExpectedEntry;
}

export const messageOf = (err: unknown): string =>
  err instanceof Error ? `${err.name}: ${err.message}` : String(err);

const mb = (bytes: number): string => (bytes / MB).toFixed(2);

/**
 * Check the file behind `handle`. Never deletes or changes it.
 *
 * @throws the browser's `NotAllowedError` when reading is not permitted:
 *   that says nothing about the file.
 */
export async function checkZipFile(
  handle: Pick<FileSystemFileHandle, 'getFile'>,
  expected: ExpectedFile,
  onProgress: (done: number, total: number) => void = () => {}
): Promise<Verdict> {
  let file: File;
  try {
    file = await handle.getFile();
  } catch (err) {
    if (err instanceof DOMException && err.name === 'NotAllowedError') {
      throw err;
    }
    return { kind: 'gone', reason: messageOf(err) };
  }

  const size = `The file has ${mb(file.size)} MB, it had ${mb(expected.oldBytes)} MB before the write.`;
  try {
    const directory = await inspectZipDirectory(file);
    if (directory.kind === 'fallback') {
      return { kind: 'broken', problems: [size, directory.message] };
    }
    return await withCappedZipEntries(
      file,
      (entries) => judge(entries, expected, file.size, size, onProgress),
      RECORDING_DIRECTORY_LIMITS
    );
  } catch (err) {
    return {
      kind: 'broken',
      problems: [size, `It cannot be read as a zip. ${messageOf(err)}`],
    };
  }
}

async function judge(
  entries: readonly Entry[],
  expected: ExpectedFile,
  fileBytes: number,
  sizeText: string,
  onProgress: (done: number, total: number) => void
): Promise<Verdict> {
  const problems: string[] = [];
  const found = new Map(entries.map((entry) => [entry.filename, entry]));
  const hasAdded = found.has(expected.added.path);
  const wanted = hasAdded ? [...expected.old, expected.added] : expected.old;

  for (const [index, want] of wanted.entries()) {
    const problem = await entryProblem(found.get(want.path), want);
    if (problem !== null) problems.push(`${want.path}: ${problem}`);
    onProgress(index + 1, wanted.length);
  }
  if (entries.length !== wanted.length) {
    problems.push(
      `The zip lists ${entries.length} entries instead of ${wanted.length}.`
    );
  }
  if (!hasAdded && fileBytes !== expected.oldBytes) problems.push(sizeText);

  if (problems.length > 0) return { kind: 'broken', problems };
  return hasAdded
    ? { kind: 'new-whole', bytes: fileBytes }
    : { kind: 'old-whole' };
}

/** What is wrong with one entry, or null. */
async function entryProblem(
  entry: Entry | undefined,
  want: ExpectedEntry
): Promise<string | null> {
  if (entry === undefined) return 'missing';
  if (entry.directory) return 'is a folder';
  if (entry.uncompressedSize !== want.size) {
    return `${entry.uncompressedSize} bytes instead of ${want.size}`;
  }
  try {
    const bytes = await entry.getData(new Uint8ArrayWriter(), {
      checkSignature: true,
      useWebWorkers: false,
    });
    return crc32(bytes) === want.crc ? null : 'wrong checksum';
  } catch (err) {
    return `cannot be read (${messageOf(err)})`;
  }
}
