/**
 * Adds the calculated photo positions to the zip of a finished recording, in
 * place. The zip may be the only copy of the recording outside the browser, so
 * each doubt before the write means that nothing is written, and the zip is
 * read back whole afterwards. The answer says whether the browser copy may go.
 *
 * @see add-photo-positions.ts.md
 */

import { PHOTO_POSITIONS_ENTRY } from 'gps-plus-slam-app-framework/ar/photo-positions-file';
import {
  DecompressionBudget,
  readZipEntryText,
} from 'gps-plus-slam-app-framework/storage';
import { DEFAULT_ARCHIVE_LIMITS } from 'gps-plus-slam-app-framework/storage/archive-limits';
import {
  appendEntriesToZipFile,
  inspectZipDirectory,
  type ParsedZipDirectory,
} from 'gps-plus-slam-app-framework/storage/zip-append';
import {
  RECORDING_DIRECTORY_LIMITS,
  withCappedZipEntries,
} from 'gps-plus-slam-app-framework/storage/zip-reader';
import { freeStorageBytes } from 'gps-plus-slam-app-framework/utils/free-storage';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import { isFileEntry } from './complete-zip';

const log = createLogger('AddPhotoPositions');

/** The zip of a finished recording, as it was written to the chosen file. */
export interface WrittenZip {
  readonly handle: FileSystemFileHandle;
  /** The file's size and `lastModified`, read back after that write. */
  readonly size: number;
  readonly lastModified: number;
  /** What was written: every later look at the file is compared with it. */
  readonly blob: Blob;
}

export type AddPositionsOutcome =
  /** The positions are in the file, and all of it was read back. */
  | { readonly kind: 'added'; readonly file: File; readonly fileCount: number }
  /** The file is as it was. */
  | { readonly kind: 'not-written'; readonly why: string }
  /** The file is not known to be whole: the browser copy must stay. */
  | { readonly kind: 'doubtful'; readonly why: string };

/** What the write needs of the page. */
export interface AddPositionsEnv {
  readonly estimate: () => Promise<StorageEstimate | undefined>;
  /** Keeps what the browser copy lacks of `zip`, until that copy goes.
   *  Rejects when it is not all kept; nothing is written then. */
  readonly keepZipOnly: (zip: Blob) => Promise<void>;
}

const notWritten = (why: string): AddPositionsOutcome => ({
  kind: 'not-written',
  why,
});
const doubtful = (why: string): AddPositionsOutcome => ({
  kind: 'doubtful',
  why,
});
const messageOf = (err: unknown): string =>
  err instanceof Error ? err.message : String(err);

/**
 * The file as it is now, when it still has the size and time of `zip`; null
 * when someone changed or removed it, or it cannot be read.
 */
export async function unchangedFile(zip: WrittenZip): Promise<File | null> {
  try {
    const file = await zip.handle.getFile();
    return file.size === zip.size && file.lastModified === zip.lastModified
      ? file
      : null;
  } catch (err) {
    log.warn('The zip cannot be read any more:', messageOf(err));
    return null;
  }
}

/** Bytes compared at a time, so that no whole zip is read into memory. */
const COMPARE_BYTES = 4 * 1024 * 1024;

/** Whether `a` and `b` begin with the same `length` bytes. */
async function sameStart(a: Blob, b: Blob, length: number): Promise<boolean> {
  if (a.size < length || b.size < length) return false;
  for (let from = 0; from < length; from += COMPARE_BYTES) {
    const to = Math.min(from + COMPARE_BYTES, length);
    const [x, y] = await Promise.all(
      [a, b].map(
        async (blob) => new Uint8Array(await blob.slice(from, to).arrayBuffer())
      )
    );
    if (x === undefined || y === undefined || x.length !== y.length) {
      return false;
    }
    for (let i = 0; i < x.length; i += 1) if (x[i] !== y[i]) return false;
  }
  return true;
}

const sameBytes = async (a: Blob, b: Blob): Promise<boolean> =>
  a.size === b.size && (await sameStart(a, b, a.size));

/**
 * What is wrong with the file after the write, or null when it is whole: the
 * recording's bytes and its old directory records are those of the zip that was
 * built, and the new entry is there once with its text.
 */
async function faultAfterWrite(
  file: File,
  before: ParsedZipDirectory,
  built: Blob,
  text: string,
  bytes: number
): Promise<string | null> {
  if (file.size !== bytes) return 'its size is not what was written';
  if (!(await sameStart(file, built, before.cdOffset))) {
    return 'the recording in it changed';
  }
  const after = await inspectZipDirectory(file);
  if (after.kind !== 'ok') return after.message;
  if (
    !(await sameStart(
      new Blob([after.cdBytes]),
      built.slice(before.cdOffset),
      before.cdSize
    ))
  ) {
    return 'its list of files changed';
  }
  // A second reader, which shares no code with the writer.
  return withCappedZipEntries(
    file,
    async (entries) => {
      // The last of the list, so finding it proves the list was read to its end.
      const entry = entries
        .filter(isFileEntry)
        .find((e) => e.filename === PHOTO_POSITIONS_ENTRY);
      if (entry === undefined) return 'the positions are not in it';
      const read = await readZipEntryText(
        entry,
        DecompressionBudget.forArchive(file.size)
      );
      return read === text ? null : 'the positions in it changed';
    },
    RECORDING_DIRECTORY_LIMITS
  );
}

/** Reads all of the file: `not-written` for `why` when it is still what was
 *  written, else `doubtful`. For whenever something about the file was not as
 *  it should be: its size and time prove nothing then. Never rejects. */
export async function comparedWhole(
  zip: WrittenZip,
  why: string
): Promise<AddPositionsOutcome> {
  try {
    const file = await zip.handle.getFile();
    return (await sameBytes(file, zip.blob)) ? notWritten(why) : doubtful(why);
  } catch (err) {
    return doubtful(`${why}; ${messageOf(err)}`);
  }
}

/** The directory of `file` when it can take the positions, or the answer when
 *  nothing is to be written. */
async function readyToWrite(
  zip: WrittenZip,
  file: File,
  textBytes: number,
  estimate: () => Promise<StorageEstimate | undefined>
): Promise<AddPositionsOutcome | ParsedZipDirectory> {
  const size = file.size + textBytes;
  // One more byte must not make a zip that the splat page refuses to open.
  if (size > DEFAULT_ARCHIVE_LIMITS.maxArchiveBytes) {
    return notWritten('the zip is too large');
  }
  const directory = await inspectZipDirectory(file);
  if (directory.kind !== 'ok') return comparedWhole(zip, directory.message);
  // What is on the disk now is not trusted: the write would build the new
  // list of files from it, and the check after the write rests on it.
  const { cdOffset } = directory;
  if (!(await sameBytes(file.slice(cdOffset), zip.blob.slice(cdOffset)))) {
    return doubtful('its list of files is not the one that was written');
  }
  // The browser writes into a copy of the whole file. An unknown amount of
  // room counts as none.
  const free = freeStorageBytes(await estimate());
  if (free === null || free < size) {
    return notWritten('there is too little room');
  }
  return directory.entries.has(PHOTO_POSITIONS_ENTRY)
    ? notWritten('the zip has photo positions already')
    : directory;
}

/**
 * Writes `text` as the photo positions into the file of `zip`. Never rejects.
 *
 * The browser writes into a copy and swaps it in at the end, so a write that
 * fails leaves the old file; that is checked here, not assumed.
 */
export async function addPhotoPositions(
  zip: WrittenZip,
  text: string,
  { estimate, keepZipOnly }: AddPositionsEnv
): Promise<AddPositionsOutcome> {
  try {
    const file = await unchangedFile(zip);
    if (file === null) {
      return doubtful('the file is not the one that was written');
    }
    const entry = new Blob([text]);
    const before = await readyToWrite(zip, file, entry.size, estimate);
    if (before.kind !== 'ok') return before;
    // The last step before the write: a page that dies in it may leave a
    // broken zip, and the browser copy lacks what only the zip has.
    try {
      await keepZipOnly(zip.blob);
    } catch (err) {
      return notWritten(`what only the zip has is not kept: ${messageOf(err)}`);
    }
    let result;
    try {
      result = await appendEntriesToZipFile(zip.handle, before, [
        {
          path: PHOTO_POSITIONS_ENTRY,
          size: entry.size,
          read: () => Promise.resolve(entry),
        },
      ]);
    } catch (err) {
      return await comparedWhole(zip, messageOf(err));
    }
    if (result.kind === 'fallback') {
      return await comparedWhole(zip, result.message);
    }
    const written = await zip.handle.getFile();
    const fault = await faultAfterWrite(
      written,
      before,
      zip.blob,
      text,
      result.bytes
    );
    return fault === null
      ? { kind: 'added', file: written, fileCount: result.fileCount }
      : doubtful(fault);
  } catch (err) {
    return doubtful(messageOf(err));
  }
}
