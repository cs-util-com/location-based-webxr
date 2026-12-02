/**
 * Zip Reader — utilities for reading recording session zip files.
 *
 * Provides production-ready functions to enumerate zip entries, extract
 * recorded Redux actions, and load session metadata from exported recording
 * zip files. Works with both Node.js (Uint8Array from fs) and browser
 * (Uint8Array from fetch/FileReader) environments.
 *
 * The recording zip format:
 *   actions/000001.json  — Redux action JSON files (1-based, zero-padded)
 *   actions/000002.json
 *   ...
 *   images/frame-000001.jpg  — captured image frames (optional; legacy: frames/)
 *   session.json             — session metadata (optional, see F1 bug)
 */

import {
  ZipReader,
  Uint8ArrayReader,
  type Entry,
  type FileEntry,
  type Reader,
} from '@zip.js/zip.js';
import { GPS_POINT_SOURCE_DEVICE, gpsPointSourceOf } from 'gps-plus-slam-js';
import { recordedGpsEventPayloads } from '../utils/gps-event-actions';
import { createLogger } from '../utils/logger';
import {
  ArchiveLimitError,
  DEFAULT_ARCHIVE_LIMITS,
  type ArchiveLimits,
} from './archive-limits';
import type { ByteSource } from './byte-source';
import {
  DecompressionBudget,
  listZipEntriesCapped,
  readZipEntryText,
} from './capped-zip-entries';
import { unpackDepthAction } from './depth-sample-codec';
import { LocalCacheByteSource } from './local-cache-byte-source';
import { ZIP_APPEND_DIRECTORY_LIMITS } from './zip-append';
import { ByteSourceReader } from './zip-byte-source-reader';

const log = createLogger('ZipReader');

// Re-export Entry type so callers don't need to import @zip.js/zip.js directly.
// (Reader is deliberately NOT re-exported: implementers of lazy readers
// subclass it from '@zip.js/zip.js' directly, and an unused re-export fails
// the workspace knip gate.)
export type { Entry } from '@zip.js/zip.js';

/**
 * Input accepted by the zip-reading helpers: either the full zip bytes
 * (the original behavior) or any zip.js {@link Reader} — e.g. a ranged
 * reader over a file descriptor — so callers scanning many large archives
 * can read only the central directory + the entries they open instead of
 * loading whole files into memory.
 *
 * Reader contract: a single Reader instance may back several helper calls
 * concurrently (see `loadRecording` in gps-plus-slam-recorder, which fans
 * out over three helpers via Promise.all), so `init()` must be idempotent
 * and `readUint8Array(index, length)` must support interleaved ranged reads.
 * The caller owns the underlying resource lifecycle (helpers close their
 * ZipReader wrappers, never the Reader's resource).
 */
export type ZipSource = Uint8Array | Reader<unknown>;

/**
 * Wrap a {@link ZipSource} in a fresh zip.js ZipReader.
 *
 * Exported deliberately: consumers outside this workspace resolve this
 * module from the published dist at runtime and probe
 * `typeof toZipReader === 'function'` as the capability marker for lazy
 * Reader support before passing anything other than Uint8Array (older
 * published versions accept only Uint8Array). Do not rename or remove
 * without treating it as a breaking API change.
 */
export function toZipReader(source: ZipSource): ZipReader<unknown> {
  return new ZipReader(
    source instanceof Uint8Array ? new Uint8ArrayReader(source) : source
  );
}

/**
 * Maximum allowed uncompressed size (in bytes) for a single action or
 * metadata JSON file inside a recording zip. Entries exceeding this limit
 * are rejected before decompression to prevent out-of-memory conditions
 * from malicious or corrupted zip files.
 *
 * 1 MB — generous for Redux action JSON; typical actions are a few KB.
 */
export const MAX_ACTION_FILE_SIZE = 1_048_576; // 1 MB

/** Shape of a single recorded Redux action (type + optional payload). */
export type RecordedAction = { type: string; payload?: unknown };

/**
 * A parsed action entry from a recording zip file.
 */
export interface ZipActionEntry {
  /** 1-based index extracted from the filename (e.g., 1 from "000001.json") */
  index: number;
  /** Original filename within the zip (e.g., "actions/000001.json") */
  filename: string;
  /** Parsed Redux action with type and optional payload */
  action: RecordedAction;
}

/**
 * The bytes of a zip Blob, a Uint8Array or a zip.js Reader as a
 * {@link ByteSource}, so every open below reads through `ByteSourceReader`
 * and its single-read cap. A Reader is initialised first: its size may be
 * known only then. Each read returns a copy, as zip.js's own readers do.
 */
async function byteSourceOf(data: Blob | ZipSource): Promise<ByteSource> {
  if (data instanceof Blob) return new LocalCacheByteSource(data);
  if (data instanceof Uint8Array) {
    return {
      size: data.length,
      read: (offset, length) =>
        Promise.resolve(data.slice(offset, offset + length)),
    };
  }
  await data.init?.();
  // A Reader handed in untyped may still report no size; every clamp of the
  // capped reader would then be NaN, so refuse it before any read. A size
  // of 0 is left to zip.js, which reports it as no zip.
  if (!Number.isSafeInteger(data.size) || data.size < 0) {
    throw new Error(
      `zip Reader reported an unusable size: ${String(data.size)}`
    );
  }
  return {
    size: data.size,
    read: (offset, length) => data.readUint8Array(offset, length),
  };
}

/**
 * Directory caps for a recording's zip. A recording holds one entry per
 * action and per image (about 20 000 an hour at the shipped defaults), so
 * it is listed under the in-place append's caps, not the downloaded-tour
 * default of `DEFAULT_ARCHIVE_LIMITS`: every reader of a recording, and
 * the append, accept the same files. Inflated bytes keep the default caps.
 */
export const RECORDING_DIRECTORY_LIMITS = ZIP_APPEND_DIRECTORY_LIMITS;

/**
 * Open a zip (a Blob or File, the bytes, or a zip.js Reader) as untrusted
 * input and hand its entries to `use`: the directory is read in one piece,
 * so no single read may pass `limits.maxDirectoryBytes`, and the walk stops
 * past `limits.maxEntries`. The reader is closed once `use` settles, so the
 * entries are read inside `use` (under the caller's own
 * `DecompressionBudget`), or after it only for bytes or a Reader the caller
 * still holds.
 *
 * @throws ArchiveLimitError at either cap; zip.js's error for bytes that
 *   are no zip (`use` is then never called); and `use`'s own rejection.
 */
export async function withCappedZipEntries<T>(
  data: Blob | ZipSource,
  use: (entries: Entry[]) => Promise<T>,
  limits: Pick<
    ArchiveLimits,
    'maxDirectoryBytes' | 'maxEntries'
  > = DEFAULT_ARCHIVE_LIMITS
): Promise<T> {
  const reader = new ZipReader(
    new ByteSourceReader(await byteSourceOf(data), limits.maxDirectoryBytes)
  );
  try {
    return await use(await listZipEntriesCapped(reader, limits.maxEntries));
  } finally {
    await reader.close();
  }
}

/**
 * Read all entries from a recording's zip file, under the directory and
 * entry caps of {@link withCappedZipEntries} at {@link RECORDING_DIRECTORY_LIMITS}.
 *
 * @param data - The zip content as a Uint8Array, or a zip.js Reader for lazy access
 * @returns Array of zip entries (directories and files)
 * @throws ArchiveLimitError past `RECORDING_DIRECTORY_LIMITS.maxDirectoryBytes`
 *   or `maxEntries`
 */
export async function readZipEntries(data: ZipSource): Promise<Entry[]> {
  return withCappedZipEntries(
    data,
    (entries) => Promise.resolve(entries),
    RECORDING_DIRECTORY_LIMITS
  );
}

/**
 * An `actions/` path SEGMENT: at the start, or after a slash. A wrapping
 * folder (`mytour/actions/000001.json`, what re-zipping a folder produces)
 * reads; a sibling whose name only ends in it (`myactions/`,
 * `old-actions/`) is never replayed into the action stream.
 */
const ACTIONS_SEGMENT = /(?:^|\/)actions\//;

/**
 * What a macOS re-zip adds: a `__MACOSX/` folder mirroring the tree and a
 * `._<name>` resource-fork file per entry. Neither is JSON, so replaying one
 * would fail the whole load of a good recording.
 */
const MACOS_METADATA = /(?:^|\/)(?:__MACOSX\/|\._[^/]*$)/;

/**
 * Is `filename` an entry a macOS re-zip adds (under `__MACOSX/`, or a
 * `._<name>` resource fork)? Never part of a recording or a tour. The ONE
 * rule: the parser's action rule below and the Tour Viewer's file key both
 * read it, so the key never counts an entry the parser skips.
 */
export function isMacOsMetadataName(filename: string): boolean {
  return MACOS_METADATA.test(filename);
}

/**
 * Is `filename` an action JSON entry: under an `actions/` segment, ending
 * `.json`, and not macOS metadata? The ONE rule for which entries the
 * parser replays, so a caller that checks a zip's action stream before
 * parsing it (the Tour Viewer's walk and folder checks) never disagrees
 * with the parser.
 */
export function isActionEntryName(filename: string): boolean {
  return (
    ACTIONS_SEGMENT.test(filename) &&
    filename.endsWith('.json') &&
    !isMacOsMetadataName(filename)
  );
}

/** `session.json` as a whole path segment, at the root or in a wrapping
 *  folder (`./session.json` included); a look-alike such as
 *  `backup-session.json` is not the session. */
const SESSION_JSON_ENTRY = /(?:^|\/)session\.json$/;

/**
 * Is `filename` a recording's `session.json`? The ONE rule for every
 * reader and writer of it (`zip-coverage-embed` rewrites the entry this
 * picks), so they never disagree about which file is the session.
 */
export function isSessionJsonEntryName(filename: string): boolean {
  return SESSION_JSON_ENTRY.test(filename);
}

/**
 * Extract the numeric index from an action filename.
 * Filenames are zero-padded like "000001.json" or "actions/000001.json".
 *
 * @param filename - The entry filename from the zip
 * @returns The numeric index, or NaN if the filename doesn't match the pattern
 */
function extractActionIndex(filename: string): number {
  // Match the last numeric segment before .json
  const match = /(\d+)\.json$/.exec(filename);
  return match ? parseInt(match[1]!, 10) : NaN;
}

/**
 * The caller's decompression budget, or one for the whole archive read
 * through `data`.
 * Called after the entries were listed, so a lazy Reader knows its size;
 * one that still reports none gets the absolute ceiling rather than the
 * small-archive floor, which would refuse a real long recording.
 */
function budgetFor(
  data: ZipSource,
  given: DecompressionBudget | undefined
): DecompressionBudget {
  if (given !== undefined) return given;
  const size = data instanceof Uint8Array ? data.length : data.size;
  return Number.isSafeInteger(size) && size > 0
    ? DecompressionBudget.forArchive(size)
    : new DecompressionBudget({
        maxEntryBytes: DEFAULT_ARCHIVE_LIMITS.maxEntryBytes,
        maxTotalBytes: DEFAULT_ARCHIVE_LIMITS.maxTotalBytes,
      });
}

/**
 * Load all recorded Redux actions from a zip file.
 *
 * Filters for JSON files in the actions/ directory, parses them, and returns
 * them sorted by filename. That is chronological order for replay because
 * `formatActionFilename` zero-pads the index to six digits, so lexicographic
 * and numeric order agree; the numeric index is extracted only to warn about
 * a name that does not fit the scheme.
 *
 * @param data - The zip content as a Uint8Array, or a zip.js Reader for lazy access
 * @param maxFileSize - Maximum allowed uncompressed size per entry (defaults to MAX_ACTION_FILE_SIZE),
 *   checked against the declared size up front AND against the bytes actually inflated
 * @param budget - The archive's decompression allowance (`capped-zip-entries`); a
 *   caller reading several parts of one archive passes one budget to all of them.
 *   Defaults to one sized from the archive (`DecompressionBudget.forArchive`).
 * @returns Array of action entries sorted by filename
 * @throws ArchiveLimitError when the inflated bytes pass a cap
 */
export async function loadActionsFromZip(
  data: ZipSource,
  maxFileSize: number = MAX_ACTION_FILE_SIZE,
  budget?: DecompressionBudget
): Promise<ZipActionEntry[]> {
  const entries = await readZipEntries(data);
  const allowance = budgetFor(data, budget);
  return loadActionsFromEntries(
    entries,
    (entry, maxBytes) => readZipEntryText(entry, allowance, maxBytes),
    maxFileSize
  );
}

/**
 * The action one entry's text holds, or null - with a warning naming the
 * file - when it holds none: malformed JSON, no `type` string, or a
 * damaged packed depth grid. A packed depth sample (scan pass S2,
 * `depth-sample-codec.ts`) gets its points back here, so every reader sees
 * the action as it was dispatched.
 */
function parseActionText(
  text: string,
  filename: string
): RecordedAction | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    log.warn(`Skipping malformed JSON in "${filename}": parse failed`);
    return null;
  }
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    typeof (parsed as RecordedAction).type !== 'string'
  ) {
    log.warn(
      `Skipping "${filename}": parsed JSON is not a valid action (missing "type" string)`
    );
    return null;
  }
  const unpacked = unpackDepthAction(parsed);
  if (!unpacked.ok) {
    log.warn(`Skipping "${filename}": ${unpacked.reason}`);
    return null;
  }
  return unpacked.action as RecordedAction;
}

/**
 * The parse of {@link loadActionsFromZip} over an entry list the caller
 * ALREADY HOLDS, each action entry read through `readText`. For a caller
 * that has checked its list and must not let a second read of the
 * directory replace it: the Tour Viewer reads a signed tour's recording
 * from the list tier 1 checked, each entry hashed by its own reader (tour
 * kit plan K1, milestone review R1) - re-listing a live range source could
 * return another directory than the one that was checked.
 *
 * @param entries - The archive's entries (directories are skipped)
 * @param read - Reads one action entry's text, given the per-file cap;
 *   its rejection is the parse's
 * @param maxFileSize - As for {@link loadActionsFromZip}
 */
export async function loadActionsFromEntries(
  entries: readonly Entry[],
  read: (entry: FileEntry, maxBytes: number) => Promise<string>,
  maxFileSize: number = MAX_ACTION_FILE_SIZE
): Promise<ZipActionEntry[]> {
  // Filter to action JSON files only
  const actionEntries = entries
    .filter((e) => !e.directory && isActionEntryName(e.filename))
    .sort((a, b) => a.filename.localeCompare(b.filename));

  const results: ZipActionEntry[] = [];

  for (const entry of actionEntries) {
    if (!entry.directory) {
      if (entry.uncompressedSize > maxFileSize) {
        throw new Error(
          `Action file "${entry.filename}" (${entry.uncompressedSize} bytes) ` +
            `exceeds maximum allowed size of ${maxFileSize} bytes`
        );
      }
      const index = extractActionIndex(entry.filename);
      if (Number.isNaN(index)) {
        log.warn(
          `Unexpected non-numeric action filename: "${entry.filename}". ` +
            'Expected pattern like "actions/000001.json". ' +
            'The file will still be processed.'
        );
      }
      const action = parseActionText(
        await read(entry, maxFileSize),
        entry.filename
      );
      if (action === null) continue;
      results.push({
        index,
        filename: entry.filename,
        action,
      });
    }
  }

  return results;
}

// ---------------------------------------------------------------------------
// Shared session-metadata extraction helper (internal)
// ---------------------------------------------------------------------------

/**
 * Extract session metadata from a zip's entries, read under
 * {@link withCappedZipEntries}.
 *
 * Finds the `session.json` entry, validates its size, extracts and parses it.
 *
 * @param entries - The archive's entries, listed under the caps
 * @param maxFileSize - Maximum allowed uncompressed size for session.json
 * @returns Parsed metadata object, or null if session.json is absent
 */
async function sessionMetadataFromEntries(
  entries: readonly Entry[],
  maxFileSize: number
): Promise<Record<string, unknown> | null> {
  const sessionEntry = entries.find(
    (e): e is FileEntry => !e.directory && isSessionJsonEntryName(e.filename)
  );

  if (!sessionEntry) {
    return null;
  }

  if (sessionEntry.uncompressedSize > maxFileSize) {
    throw new Error(
      `Session file "${sessionEntry.filename}" (${sessionEntry.uncompressedSize} bytes) ` +
        `exceeds maximum allowed size of ${maxFileSize} bytes`
    );
  }

  // Counted while inflating too: the check above reads the DECLARED size.
  const text = await readZipEntryText(
    sessionEntry,
    new DecompressionBudget({
      maxEntryBytes: maxFileSize,
      maxTotalBytes: maxFileSize,
    })
  );
  return JSON.parse(text) as Record<string, unknown>;
}

/**
 * Load session metadata from session.json in the zip file.
 *
 * Returns null if session.json is absent (graceful degradation for
 * recordings created before the metadata writing bug was fixed).
 *
 * @param data - The zip content as a Uint8Array, or a zip.js Reader for lazy access
 * @param maxFileSize - Maximum allowed uncompressed size per entry (defaults to MAX_ACTION_FILE_SIZE)
 * @returns Parsed session metadata, or null if not found
 * @throws ArchiveLimitError past a directory, entry-count or inflated cap
 */
export async function loadSessionMetadata(
  data: ZipSource,
  maxFileSize: number = MAX_ACTION_FILE_SIZE
): Promise<Record<string, unknown> | null> {
  return withCappedZipEntries(
    data,
    (entries) => sessionMetadataFromEntries(entries, maxFileSize),
    RECORDING_DIRECTORY_LIMITS
  );
}

/**
 * Load session metadata from session.json in a zip file provided as a Blob.
 *
 * Unlike `loadSessionMetadata(Uint8Array)`, this variant reads only the
 * central directory and the target entry from the Blob (slices of it), not
 * the entire file contents. This is critical for memory-efficient scanning
 * of many large recording zips (e.g., during
 * `discoverScenariosFromZipMetadata`).
 *
 * Since `File` extends `Blob`, this works directly with file handles:
 *   const file = await handle.getFile();
 *   const meta = await loadSessionMetadataFromBlob(file);
 *
 * @param blob - A Blob or File containing the zip data
 * @param maxFileSize - Maximum allowed uncompressed size per entry (defaults to MAX_ACTION_FILE_SIZE)
 * @returns Parsed session metadata, or null if session.json is not found
 * @throws ArchiveLimitError past a directory, entry-count or inflated cap
 */
export async function loadSessionMetadataFromBlob(
  blob: Blob,
  maxFileSize: number = MAX_ACTION_FILE_SIZE
): Promise<Record<string, unknown> | null> {
  return withCappedZipEntries(
    blob,
    (entries) => sessionMetadataFromEntries(entries, maxFileSize),
    RECORDING_DIRECTORY_LIMITS
  );
}

// ---------------------------------------------------------------------------
// GPS path extraction (Blob-based, memory-efficient)
// ---------------------------------------------------------------------------

/** A lightweight GPS coordinate pair (Leaflet convention: lat/lng). */
export interface GpsPathCoord {
  readonly lat: number;
  readonly lng: number;
  /**
   * Horizontal accuracy in meters (1σ), if the source GPS event included it.
   * Used by 2D-map previews to draw a per-event accuracy circle.
   */
  readonly accuracy?: number;
}

type RecordedPoint = {
  latitude?: unknown;
  longitude?: unknown;
  latLongAccuracy?: unknown;
  source?: unknown;
};

function isDeviceFixWithCoords(
  gps: RecordedPoint | null | undefined
): gps is RecordedPoint & { latitude: number; longitude: number } {
  return (
    !!gps &&
    typeof gps.latitude === 'number' &&
    typeof gps.longitude === 'number' &&
    // Any value is safe here: a stamp that is not a known source reads as
    // 'unknown' at runtime, whatever its type.
    gpsPointSourceOf(gps as { source?: string }) === GPS_POINT_SOURCE_DEVICE
  );
}

/** One recorded GPS event payload's track point, or null when it has no
 *  numeric coordinates or is not a device fix. Reads both the old
 *  (`gpsPoint`) and the new (`rawGpsPoint`) payload format. A synthetic QR
 *  vote sits up to 30 m along its code's face, where nobody walked, so it is
 *  no track point (and no coverage); neither is a reading whose source stamp
 *  is unknown - the core's `gpsPointSourceOf` never rounds that to device. */
function gpsPathCoordOf(event: unknown): GpsPathCoord | null {
  if (typeof event !== 'object' || event === null) return null;
  const payload = event as {
    rawGpsPoint?: RecordedPoint;
    gpsPoint?: RecordedPoint;
  };
  const gps = payload.rawGpsPoint ?? payload.gpsPoint;
  if (!isDeviceFixWithCoords(gps)) return null;
  const accuracy =
    typeof gps.latLongAccuracy === 'number' && gps.latLongAccuracy > 0
      ? gps.latLongAccuracy
      : undefined;
  return {
    lat: gps.latitude,
    lng: gps.longitude,
    ...(accuracy !== undefined ? { accuracy } : {}),
  };
}

/**
 * Extract GPS coordinates from a recording zip provided as a Blob.
 *
 * Reads slices of the Blob, never the whole file, under the archive caps:
 * the directory through {@link withCappedZipEntries}, each action under
 * `maxFileSize` and the archive's `DecompressionBudget`. Reads all action
 * JSON files, identifies the GPS actions (`gpsData/recordGpsEvent`, and
 * every event of a `gpsData/recordGpsEventBatch`), and returns only the
 * lightweight `{ lat, lng }` pairs; all other action data is discarded
 * immediately.
 *
 * Returns coordinates in chronological order (sorted by action filename).
 * Returns an empty array if the zip is invalid, contains no GPS actions or
 * passes a cap (the refusal is logged as a warning).
 *
 * @param blob - A Blob or File containing the zip data
 * @param maxFileSize - Maximum allowed uncompressed size per action entry
 * @returns Array of GPS coordinates in chronological order
 */
export async function loadGpsPathFromBlob(
  blob: Blob,
  maxFileSize: number = MAX_ACTION_FILE_SIZE
): Promise<GpsPathCoord[]> {
  try {
    return await withCappedZipEntries(
      blob,
      async (entries) => {
        const budget = DecompressionBudget.forArchive(blob.size);
        const actionEntries = entries
          .filter(
            (e): e is FileEntry => !e.directory && isActionEntryName(e.filename)
          )
          .sort((a, b) => a.filename.localeCompare(b.filename));

        const coords: GpsPathCoord[] = [];

        for (const entry of actionEntries) {
          if (entry.uncompressedSize > maxFileSize) {
            continue;
          }

          const text = await readZipEntryText(entry, budget, maxFileSize);
          let action: unknown;
          try {
            action = JSON.parse(text);
          } catch {
            continue;
          }

          // One fix per `recordGpsEvent`, every fix of a `recordGpsEventBatch`
          // (core 1.26; the Tour Viewer's device fix with its ring), each read
          // the same way.
          for (const event of recordedGpsEventPayloads(action)) {
            const coord = gpsPathCoordOf(event);
            if (coord !== null) coords.push(coord);
          }
        }

        return coords;
      },
      RECORDING_DIRECTORY_LIMITS
    );
  } catch (err) {
    if (err instanceof ArchiveLimitError) {
      log.warn(`GPS path not read: ${err.message}`);
    }
    return [];
  }
}

// ---------------------------------------------------------------------------
// Extension contributor reader (Iter 2 of boundary cleanup)
// ---------------------------------------------------------------------------

/**
 * A single file pulled out of a contributor-owned subdirectory inside a
 * recording zip. Returned by {@link loadEntriesFromSubdir}.
 *
 * `getText()` is lazy: callers pay the decompression cost only for files they
 * actually open, so iterating an entire `refPoints/` subdir to harvest a few
 * entries stays cheap.
 */
export interface ZipSubdirEntry {
  /** Filename relative to the subdir (e.g. `'42.json'`, not `'refPoints/42.json'`). */
  readonly relativePath: string;
  /** Original full filename inside the ZIP (`'refPoints/42.json'`). */
  readonly fullPath: string;
  /** Uncompressed size in bytes. */
  readonly uncompressedSize: number;
  /** Lazily decode the entry as UTF-8 text. */
  getText(): Promise<string>;
}

/**
 * Enumerate every file under a single top-level subdirectory of a recording
 * zip. Mirrors the writer-side {@link ZipExportContributor} seam so consumers
 * (typically the recorder) can read back what they wrote without
 * re-implementing zip enumeration.
 *
 * Skips directory entries and files outside `subdir`. Sorts entries by
 * `relativePath` for deterministic iteration. Returns an empty array when
 * the subdir is absent (graceful degradation for older zips).
 *
 * @param data - The zip content as a Uint8Array, or a zip.js Reader for lazy access
 * @param subdir - Top-level subdir to scan (no leading or trailing `/`)
 */
export async function loadEntriesFromSubdir(
  data: ZipSource,
  subdir: string
): Promise<ZipSubdirEntry[]> {
  if (!subdir || subdir.includes('/') || subdir.startsWith('.')) {
    throw new Error(
      `subdir must be a non-empty single path segment, got: ${JSON.stringify(subdir)}`
    );
  }

  const prefix = `${subdir}/`;
  const entries = await readZipEntries(data);
  const budget = budgetFor(data, undefined);

  const matching = entries
    .filter(
      (e): e is FileEntry =>
        !e.directory && e.filename.startsWith(prefix) && e.filename !== prefix
    )
    .sort((a, b) => a.filename.localeCompare(b.filename));

  return matching.map((entry) => ({
    relativePath: entry.filename.slice(prefix.length),
    fullPath: entry.filename,
    uncompressedSize: entry.uncompressedSize,
    getText: () =>
      readZipEntryText(entry, budget, DEFAULT_ARCHIVE_LIMITS.maxTextEntryBytes),
  }));
}
