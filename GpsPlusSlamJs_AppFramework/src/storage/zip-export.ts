/**
 * ZIP Export Module
 *
 * Exports OPFS session data as ZIP files for download.
 * Uses @zip.js/zip.js library for streaming ZIP creation and reading.
 *
 * The ZIP uses "store" mode (no compression) because:
 * 1. Images are already compressed (JPEG)
 * 2. Faster packaging
 * 3. Simpler implementation
 *
 * @zip.js/zip.js was chosen over fflate because:
 * - Supports streaming reads and writes (needed for periodic sync to external file)
 * - Can append to existing ZIP files via prependZip
 * - Actively maintained with good TypeScript support
 * - Built-in Web Worker support for non-blocking compression
 */

import { BlobWriter, ZipWriter, BlobReader } from '@zip.js/zip.js';
import { createLogger } from '../utils/logger';
import { getSessionsRootHandle } from './opfs-storage';
import { assertSafeZipEntryPaths } from './zip-entry-path.js';
import { writeFileOrAbort } from './write-file-or-abort';
import { classifyPickerRejection } from './picker-errors.js';

const log = createLogger('ZipExport');

// ============================================================================
// Types
// ============================================================================

/**
 * Result of a ZIP export operation.
 * Provides the blob and metadata for share + summary display.
 */
export interface ZipExportResult {
  /** The ZIP blob ready for download or sharing */
  readonly blob: Blob;
  /** Number of files packaged in the ZIP */
  readonly fileCount: number;
}

/**
 * Helper passed to a {@link ZipExportContributor.contribute} callback for
 * appending blobs to the ZIP under a stable, contributor-owned subdirectory.
 *
 * The framework prepends the contributor's `subdir` to the supplied
 * `relativePath` automatically, so contributors only think in terms of paths
 * relative to their own subdir (e.g. `'42.json'`, not `'refPoints/42.json'`).
 */
export type ZipContributorAddFile = (
  relativePath: string,
  blob: Blob
) => Promise<void>;

/**
 * Extension contributor that lets a consumer (typically the recorder)
 * append app-specific files to a session ZIP without forking the
 * framework's ZIP writer.
 *
 * Each contributor declares a top-level subdirectory it owns inside the
 * ZIP (e.g. the recorder uses `refPoints/`). The framework calls
 * {@link contribute} after writing all framework-owned sections.
 *
 * Contributors must:
 *  - Only write files under their declared `subdir` (the framework enforces
 *    this by routing every `addFile` call through the prefix).
 *  - Tolerate an empty source (e.g. a session with no ref points) by
 *    returning `0` instead of throwing.
 */
export interface ZipExportContributor {
  /** Top-level subdirectory inside the ZIP (no leading or trailing `/`). */
  readonly subdir: string;
  /**
   * Append files for this contributor. Implementations call `addFile`
   * once per file with a path relative to {@link subdir}.
   *
   * @returns Number of files added so the framework's `fileCount` total
   *   stays accurate for download summaries.
   */
  contribute(addFile: ZipContributorAddFile): Promise<number>;
}

/**
 * One progress report of {@link ExportSessionAsZipOptions.onProgress}.
 *
 * Counts only the files of the session directory: the directory is listed
 * before the first file is added, so `filesTotal` is exact from the first
 * report. Contributor files are not counted; they are the short tail a
 * caller can show as "finishing".
 */
export interface ZipExportProgress {
  /** Directory files added to the archive so far (1-based, +1 per report). */
  readonly filesDone: number;
  /** All files of the session directory. Constant within one export. */
  readonly filesTotal: number;
  /** Sum of the sizes of the files added so far, in bytes. */
  readonly bytesDone: number;
}

/**
 * Options for {@link exportSessionAsZip}.
 */
export interface ExportSessionAsZipOptions {
  /**
   * Optional list of {@link ZipExportContributor}s. Each is invoked after
   * framework-owned sections have been written. Order is preserved in the
   * resulting ZIP central directory but has no semantic effect.
   */
  readonly contributors?: readonly ZipExportContributor[];
  /**
   * Called after each session-directory file is added. A throwing listener
   * is logged and ignored: the archive is the product, the report is
   * decoration.
   */
  readonly onProgress?: (progress: ZipExportProgress) => void;
}

// ============================================================================
// Internal Helpers
// ============================================================================

/**
 * Get the OPFS sessions directory handle from the layout owner
 * (quality-review G-9 — this used to re-derive the
 * `'gps-plus-slam'/'sessions'` path itself, so a root re-nesting in
 * `opfs-storage.ts` would have silently broken export only).
 */
function getSessionsHandle(): FileSystemDirectoryHandle {
  const sessions = getSessionsRootHandle();
  if (!sessions) {
    throw new Error(
      'OPFS storage not initialized — call initOpfsStorage() before exporting'
    );
  }
  return sessions;
}

/** One file of the session directory, found by {@link listDirectoryFiles}. */
export interface DirectoryFile {
  readonly dirHandle: FileSystemDirectoryHandle;
  readonly name: string;
  readonly relativePath: string;
}

/**
 * How Chromium ends the name of the file a running `createWritable()` writes
 * into. It is listed like any other file and gone once the write closes; one
 * that stays was left by a page that ended while it wrote.
 */
const UNFINISHED_WRITE = '.crswap';

/**
 * List every file under a directory, depth first, in the directory's own
 * iteration order (the order the archive used before the list existed).
 *
 * LISTED FIRST, ADDED SECOND so a progress report can carry an exact total
 * without a second walk; holding names and handles costs a few bytes per
 * file, never file contents.
 *
 * The browser's own files of unfinished writes are left out: a recording is
 * packed while it still writes, and reading one that is gone by then would
 * fail the whole archive.
 */
export async function listDirectoryFiles(
  dirHandle: FileSystemDirectoryHandle,
  basePath: string = '',
  out: DirectoryFile[] = []
): Promise<DirectoryFile[]> {
  for await (const entry of dirHandle.values()) {
    const relativePath = basePath ? `${basePath}/${entry.name}` : entry.name;
    if (entry.kind === 'file') {
      if (entry.name.endsWith(UNFINISHED_WRITE)) continue;
      out.push({ dirHandle, name: entry.name, relativePath });
    } else if (entry.kind === 'directory') {
      const subDirHandle = await dirHandle.getDirectoryHandle(entry.name);
      await listDirectoryFiles(subDirHandle, relativePath, out);
    }
  }
  return out;
}

/**
 * Stream all files from a directory recursively into a ZipWriter.
 * Files are read one at a time and immediately added to the ZIP,
 * keeping memory usage proportional to a single file (not the total).
 *
 * @returns Number of files added
 */
async function streamDirectoryToZip(
  dirHandle: FileSystemDirectoryHandle,
  zipWriter: ZipWriter<unknown>,
  written: Set<string>,
  onProgress?: (progress: ZipExportProgress) => void
): Promise<number> {
  const files = await listDirectoryFiles(dirHandle);
  let bytesDone = 0;
  for (const [index, entry] of files.entries()) {
    const fileHandle = await entry.dirHandle.getFileHandle(entry.name);
    const file = await fileHandle.getFile();
    await zipWriter.add(entry.relativePath, new BlobReader(file));
    written.add(entry.relativePath);
    bytesDone += file.size;
    if (onProgress) {
      try {
        onProgress({
          filesDone: index + 1,
          filesTotal: files.length,
          bytesDone,
        });
      } catch (err) {
        log.warn('ZIP progress listener threw; packaging continues:', err);
      }
    }
  }
  return files.length;
}

// Per-session ref-point ZIP filtering moved to the recorder app in Iter 3 of
// the AppFramework / RecorderApp boundary cleanup. Recorder consumers now
// register a `ZipExportContributor` via `exportSessionAsZip({ contributors })`.

// ============================================================================
// Public API
// ============================================================================

/**
 * Export a flat-layout session from OPFS as a ZIP blob.
 *
 * The ZIP structure mirrors the OPFS session structure:
 * - session.json (at root)
 * - actions/000001.json, actions/000002.json, ...
 * - images/frame-000001.jpg, images/frame-000002.jpg, ... (legacy: frames/)
 *
 * Uses "store" mode (compression level 0) for fast packaging. Consumers with a
 * different on-disk layout (one that nests sessions under a named bucket)
 * resolve their own session handle and call {@link exportSessionHandleAsZip}.
 *
 * @param sessionName - Name of the session folder under `sessions/`.
 * @returns ZIP export result with blob and file count
 * @throws Error if the session is not found
 */
export async function exportSessionAsZip(
  sessionName: string,
  options?: ExportSessionAsZipOptions
): Promise<ZipExportResult> {
  log.info(`Exporting session: ${sessionName}`);

  const sessionsDir = getSessionsHandle();
  let sessionHandle: FileSystemDirectoryHandle;
  try {
    sessionHandle = await sessionsDir.getDirectoryHandle(sessionName);
  } catch {
    throw new Error(`Session "${sessionName}" not found in OPFS storage`);
  }

  return exportSessionHandleAsZip(sessionHandle, options);
}

/**
 * Stream an already-resolved session directory handle to a ZIP blob, running
 * any caller-supplied extension {@link ZipExportContributor}s after the
 * framework-owned files.
 *
 * This is the layout-agnostic core of {@link exportSessionAsZip}: consumers
 * that resolve a session directory handle themselves (e.g. an app that nests
 * sessions under its own grouping layer) call this directly so the framework's
 * ZIP schema stays the single source of truth without the framework needing to
 * know how the handle was located.
 *
 * @param sessionHandle - The session directory to package (must contain the
 *   framework-owned `session.json` / `actions/` / `images/` tree).
 * @returns ZIP export result with blob and file count.
 */
export async function exportSessionHandleAsZip(
  sessionHandle: FileSystemDirectoryHandle,
  options?: ExportSessionAsZipOptions
): Promise<ZipExportResult> {
  const blobWriter = new BlobWriter('application/zip');
  const zipWriter = new ZipWriter(blobWriter, { level: 0 });

  const { fileCount } = await addSessionEntries(
    zipWriter,
    sessionHandle,
    options
  );

  const blob = await zipWriter.close();
  log.info(`ZIP created: ${blob.size} bytes, ${fileCount} files`);

  return { blob, fileCount };
}

/**
 * Write the session directory's files, then each contributor's, into
 * `zipWriter`. Returns the file count and every path written, so a caller
 * that carries entries over from an older archive skips the ones the
 * rebuild produced.
 */
async function addSessionEntries(
  zipWriter: ZipWriter<unknown>,
  sessionHandle: FileSystemDirectoryHandle,
  options?: ExportSessionAsZipOptions
): Promise<{ fileCount: number; written: Set<string> }> {
  const written = new Set<string>();
  let fileCount = await streamDirectoryToZip(
    sessionHandle,
    zipWriter,
    written,
    options?.onProgress
  );

  // Caller-supplied extension contributors. Each owns a single top-level
  // subdir; the framework prepends that subdir to every file path, and the
  // composed path is what gets validated, so a contributor cannot write
  // outside its own namespace.
  const contributors = options?.contributors ?? [];
  const seenSubdirs = new Set<string>();
  for (const contributor of contributors) {
    const subdir = contributor.subdir;
    if (!subdir || subdir.includes('/') || subdir.startsWith('.')) {
      throw new Error(
        `ZipExportContributor.subdir must be a non-empty single path segment, got: ${JSON.stringify(
          subdir
        )}`
      );
    }
    if (seenSubdirs.has(subdir)) {
      throw new Error(
        `Duplicate ZipExportContributor.subdir registered: ${subdir}`
      );
    }
    seenSubdirs.add(subdir);

    const addFile: ZipContributorAddFile = async (relativePath, blob) => {
      const path = `${subdir}/${relativePath}`;
      // The shared rule set (zip-entry-path.ts): absolute paths,
      // backslashes, '.'/'..' segments, empty segments and trailing slashes
      // are all rejected. Without it, a contributor could escape its subdir
      // (e.g. `../actions/000001.json`) and overwrite framework-owned files.
      try {
        assertSafeZipEntryPaths([path]);
      } catch (err) {
        throw new Error(
          `ZipExportContributor relative path is unsafe: ${err instanceof Error ? err.message : String(err)}`,
          { cause: err }
        );
      }
      await zipWriter.add(path, new BlobReader(blob));
      written.add(path);
    };
    fileCount += await contributor.contribute(addFile);
  }
  return { fileCount, written };
}

/** One entry carried over from an older archive into a rebuilt one. Read
 *  only when the rebuild did not write its path, so the older archive's
 *  images (which the rebuild writes again) are never inflated. */
export interface CarriedZipEntry {
  readonly path: string;
  read(): Promise<Blob>;
}

/** Options for {@link streamSessionZipToFile}. */
export interface StreamSessionZipOptions extends ExportSessionAsZipOptions {
  /**
   * Entries added after the session's and the contributors' files, each
   * only when the rebuild did not write that path itself: what an older
   * archive holds that the rebuild cannot produce again.
   */
  readonly carryOver?: readonly CarriedZipEntry[];
}

/** What {@link streamSessionZipToFile} wrote. */
export interface StreamedZipResult {
  /** Files in the archive, carried entries included. */
  readonly fileCount: number;
  /** Bytes handed to the file: the archive's size. */
  readonly bytes: number;
  /** Carried entries that were written (the others the rebuild produced). */
  readonly carried: number;
}

/**
 * Write a session's ZIP straight into `fileHandle`, streamed: zip.js hands
 * each chunk to the file's writable as it is produced, so no whole-archive
 * Blob is held (a rewrite of a recording of hundreds of MB, or a queue of
 * them, keeps one file's chunk in memory).
 *
 * A failure at any point ABORTS the writable, so the browser discards the
 * swap file and the file keeps its earlier content (the same rule as
 * {@link writeFileOrAbort}); the error is rethrown. Only `close()` commits.
 * The caller reads the file's size back against `bytes` before it treats
 * the archive as written.
 */
export async function streamSessionZipToFile(
  sessionHandle: FileSystemDirectoryHandle,
  fileHandle: FileSystemFileHandle,
  options?: StreamSessionZipOptions
): Promise<StreamedZipResult> {
  const writable = await fileHandle.createWritable();
  let bytes = 0;
  try {
    // The file's writable is driven through this adapter, never handed to
    // zip.js itself: zip.js would lock it, and a locked stream cannot be
    // aborted.
    const sink = new WritableStream<Uint8Array<ArrayBuffer>>({
      write: async (chunk) => {
        await writable.write(chunk);
        bytes += chunk.byteLength;
      },
    });
    const zipWriter = new ZipWriter(sink, { level: 0 });
    const { fileCount, written } = await addSessionEntries(
      zipWriter,
      sessionHandle,
      options
    );
    let carried = 0;
    for (const entry of options?.carryOver ?? []) {
      if (written.has(entry.path)) continue;
      assertSafeZipEntryPaths([entry.path]);
      await zipWriter.add(entry.path, new BlobReader(await entry.read()));
      written.add(entry.path);
      carried += 1;
    }
    await zipWriter.close();
    await writable.close();
    log.info(
      `ZIP streamed to file: ${bytes} bytes, ${fileCount + carried} files (${carried} carried over)`
    );
    return { fileCount: fileCount + carried, bytes, carried };
  } catch (error: unknown) {
    // See writeFileOrAbort: abort discards the swap file and releases the
    // handle; a failing abort must not mask the original error.
    await writable.abort().catch(() => {});
    throw error instanceof Error ? error : new Error(String(error));
  }
}

/**
 * Sync current OPFS session data to an external file handle.
 *
 * This is used for periodic sync during recording to save data to the user's
 * chosen location (obtained via showSaveFilePicker). The function:
 * 1. Reads all current session data from OPFS
 * 2. Creates a ZIP in memory
 * 3. Writes the ZIP to the external file handle
 *
 * This provides crash safety combined with OPFS - even if the app crashes,
 * the last synced ZIP contains all data up to that point.
 *
 * @param fileHandle - File handle from showSaveFilePicker
 * @param sessionName - Name of the session folder under `sessions/`
 * @returns ZIP export result with blob and file count
 * @throws Error if the session is not found
 */
export async function syncToExternalZip(
  fileHandle: FileSystemFileHandle,
  sessionName: string,
  options?: ExportSessionAsZipOptions
): Promise<ZipExportResult> {
  log.info(`Syncing to external ZIP: ${sessionName}`);

  // Export session as blob
  const result = await exportSessionAsZip(sessionName, options);

  // Write to external file handle: aborted on failure, so the last good
  // ZIP stays (writeFileOrAbort).
  await writeFileOrAbort(fileHandle, result.blob);

  log.info(`Synced ${result.blob.size} bytes to external file`);

  return result;
}

/**
 * Trigger a file download in the browser.
 *
 * Uses showSaveFilePicker if available (for better UX on desktop),
 * falls back to <a download> for broader compatibility.
 *
 * @param blob - The blob to download
 * @param filename - Suggested filename
 * @returns `true` when a download or save was started; `false` when the
 *   user dismissed the save picker, in which case nothing was written. A
 *   caller whose next step assumes the file exists (the Tour Viewer's
 *   finish step) keeps its download control live on `false`; before this
 *   result the cancelled path was silent.
 */
export async function downloadZip(
  blob: Blob,
  filename: string
): Promise<boolean> {
  return downloadBlob(blob, filename, ZIP_FILE_TYPE);
}

/** What the save picker offers to filter by. */
export interface DownloadFileType {
  /** Shown in the picker's filter row, e.g. "ZIP Archive". */
  description: string;
  /** The MIME type, e.g. `application/pdf`. */
  mimeType: string;
  /** The extension WITH its dot, e.g. `.pdf`. */
  extension: string;
}

/** A recording or tour archive - the type both apps' zips are saved as. */
export const ZIP_FILE_TYPE: DownloadFileType = {
  description: 'ZIP Archive',
  mimeType: 'application/zip',
  extension: '.zip',
};

/** A printable document - the Tour Viewer's sheet of numbered codes. */
export const PDF_FILE_TYPE: DownloadFileType = {
  description: 'PDF Document',
  mimeType: 'application/pdf',
  extension: '.pdf',
};

/** A JSON data file - app reports and perf logs. */
export const JSON_FILE_TYPE: DownloadFileType = {
  description: 'JSON File',
  mimeType: 'application/json',
  extension: '.json',
};

/** A rejection's message for a log line; a non-error is stringified. */
function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Trigger a file download, with the picker filtered to `fileType`.
 *
 * Generalised from `downloadZip` when a second kind of file needed the same
 * save path (the printable PDF of QR codes): the picker's type filter was
 * the only zip-specific thing in it, and a second copy of the
 * picker-then-anchor dance is exactly the duplication this repo keeps
 * finding. `downloadZip` stays as the zip-shaped call its callers already
 * make.
 *
 * @returns `true` when a download or save was started; `false` when the
 *   user dismissed the save picker, in which case nothing was written.
 * @param onWriteFailed Called when the picked file could not be written and
 *   the download is started in its place: whether that one arrives is not
 *   known, so a caller that would now delete its own copy should not.
 */
export async function downloadBlob(
  blob: Blob,
  filename: string,
  fileType: DownloadFileType,
  onWriteFailed?: () => void
): Promise<boolean> {
  // Try File System Access API first (better UX on desktop)
  if ('showSaveFilePicker' in window && window.showSaveFilePicker) {
    let handle: FileSystemFileHandle | null = null;
    try {
      handle = await window.showSaveFilePicker({
        suggestedName: filename,
        types: [
          {
            description: fileType.description,
            accept: { [fileType.mimeType]: [fileType.extension] },
          },
        ],
      });
    } catch (err) {
      if (classifyPickerRejection(err) === 'cancelled') {
        // User cancelled - don't fall through
        log.info('User cancelled save dialog');
        return false;
      }
      // Fall through to <a download> fallback
      log.warn('showSaveFilePicker failed, using fallback:', messageOf(err));
    }
    if (handle !== null) {
      try {
        // Aborted on failure: a close() after a failed write would commit a
        // partial file over the one the user picked (writeFileOrAbort).
        await writeFileOrAbort(handle, blob);
        log.info(`Saved via File System Access API: ${filename}`);
        return true;
      } catch (err) {
        // A failed write keeps the rule it had before the pick and the
        // write were split (download-blob.test.ts): an error NAMED
        // AbortError ends like a dismissed dialog, anything else falls
        // through to the download as well.
        if (
          (err as { readonly name?: unknown } | null)?.name === 'AbortError'
        ) {
          log.info('User cancelled save dialog');
          return false;
        }
        log.warn(
          'Writing the picked file failed, using fallback:',
          messageOf(err)
        );
        onWriteFailed?.();
      }
    }
  }

  // Fallback: <a download> approach
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  // Clean up the object URL after a delay. TEN seconds, not one: the
  // recorder's own copy of this fallback carried that value with a reason -
  // on slower Android browsers the click event can propagate
  // asynchronously, and revoking too early cancels the download. When the
  // two copies were merged (r665) the longer, reasoned value won; nothing
  // depends on the URL being released sooner.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);

  log.info(`Download triggered via <a download>: ${filename}`);
  return true;
}
