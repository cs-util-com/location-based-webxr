/**
 * `packFilesAsZip` - write a set of in-memory entries into an UNCOMPRESSED
 * zip. The one store-mode writer for archives built from bytes the caller
 * already holds (the OPFS session exporter in `zip-export.ts` streams from
 * directory handles instead); the rebuild and the coverage embed both go
 * through it.
 *
 * Store mode, not DEFLATE: a range-reading consumer (`open-remote-archive`)
 * slices an entry out as plain bytes with no decompression step - the same
 * convention `zip-export.ts` uses - and the payloads (JPEG, JSON) gain
 * nothing from compression.
 *
 * Absorbed from community PR #321 and hardened per its review: every path
 * is validated through `zip-entry-path.ts` and every payload's type is
 * checked before a byte is written (so a rejected call never leaves a
 * partial archive - and `JSON.stringify` returning `undefined` for an
 * unserialisable value is caught here, not as a mid-write library error),
 * and a failure of the underlying writer surfaces as
 * {@link ZipPackagingError}. The manifest is not special here (the PR had a
 * separate `manifest` parameter): it is an entry like any other, which is
 * what lets the rebuild replace it.
 */

import {
  BlobReader,
  TextReader,
  Uint8ArrayReader,
  Writer,
  ZipWriter,
} from '@zip.js/zip.js';

import { assertSafeZipEntryPaths } from './zip-entry-path.js';

/** One entry to write: bytes (or text) at `path` inside the archive. */
export interface ZipEntryInput {
  readonly path: string;
  readonly data: Blob | Uint8Array | string;
}

/**
 * An entry whose payload is made only when the writer reaches it, so a
 * caller with large payloads holds one at a time instead of all of them.
 */
export interface LazyZipEntryInput {
  readonly path: string;
  readonly load: () => ZipEntryInput['data'];
}

/** What the packer writes: an entry with its payload, or a lazy one. */
export type ZipEntrySource = ZipEntryInput | LazyZipEntryInput;

const isLazy = (entry: ZipEntrySource): entry is LazyZipEntryInput =>
  'load' in entry && typeof entry.load === 'function';

/** Every failure this module reports. */
export class ZipPackagingError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'ZipPackagingError';
  }
}

/** How the packer writes; every field is optional. */
export interface PackZipOptions {
  /**
   * Stamp every entry with the zip format's earliest date (1980-01-01) and
   * leave out the extended time field, so the archive carries no clock time
   * and the same entries pack to the same bytes. Default: the current time.
   */
  readonly timeless?: boolean;
}

/** Bytes gathered before they become one Blob segment. */
const SEGMENT_BYTES = 8_000_000;

/**
 * Gathers the archive into Blob segments of about `SEGMENT_BYTES` as it is
 * written, and joins them into one Blob at the end. zip.js's `BlobWriter`
 * keeps every chunk until close and then copies them into the Blob, so a
 * large archive is held twice while it closes (measured in Node: a 92 MB
 * archive held 186 to 281 MB, this writer 99 to 104 MB). A browser can
 * move each segment out of the page's heap as soon as it is made.
 */
class SegmentedBlobWriter extends Writer<Blob> {
  private readonly segments: Blob[] = [];
  private pending: Uint8Array[] = [];
  private pendingBytes = 0;

  override writeUint8Array(array: Uint8Array): Promise<void> {
    this.pending.push(array);
    this.pendingBytes += array.length;
    if (this.pendingBytes >= SEGMENT_BYTES) this.flush();
    return Promise.resolve();
  }

  override getData(): Promise<Blob> {
    this.flush();
    return Promise.resolve(
      new Blob(this.segments, { type: 'application/zip' })
    );
  }

  private flush(): void {
    if (this.pending.length === 0) return;
    this.segments.push(new Blob(this.pending as BlobPart[]));
    this.pending = [];
    this.pendingBytes = 0;
  }
}

/** The DOS date's first day: the stamp of a timeless archive's entries. */
const TIMELESS_DATE = new Date(1980, 0, 1);

/** Store mode: no DEFLATE, so entries stay byte-range readable. */
const STORE_LEVEL = 0;

function readerFor(data: ZipEntryInput['data']) {
  if (typeof data === 'string') return new TextReader(data);
  if (data instanceof Uint8Array) return new Uint8ArrayReader(data);
  return new BlobReader(data);
}

function isWritableData(data: unknown): data is ZipEntryInput['data'] {
  return (
    typeof data === 'string' ||
    data instanceof Uint8Array ||
    data instanceof Blob
  );
}

/** The pre-write checks shared by the packer and the rebuild's new entries:
 *  throws {@link ZipPackagingError} naming the caller. */
export function assertWritableZipEntries(
  entries: readonly ZipEntryInput[],
  caller: string
): void {
  assertSafeNewZipPaths(entries, caller);
  assertWritableZipData(entries, caller);
}

/**
 * The PATH rules alone: shape and no duplicates.
 *
 * Split out because `rebuildZipWithEntries` needs to relax exactly this
 * half - and only for a name the input archive already carries, which it
 * has to repeat verbatim in order to replace that entry. Everything else
 * still applies to every entry, and separating them is what keeps the
 * relaxation from quietly widening (PR #438 review).
 */
export function assertSafeNewZipPaths(
  entries: readonly { readonly path: string }[],
  caller: string
): void {
  try {
    assertSafeZipEntryPaths(entries.map((e) => e.path));
  } catch (err) {
    throw new ZipPackagingError(
      `${caller}: ${err instanceof Error ? err.message : String(err)}`,
      { cause: err }
    );
  }
}

/** The PAYLOAD rule alone: every entry must carry something writable. It
 *  applies to an archive-derived name exactly as to an invented one - the
 *  name says nothing about the bytes. */
export function assertWritableZipData(
  entries: readonly ZipEntryInput[],
  caller: string
): void {
  for (const entry of entries) {
    if (!isWritableData(entry.data)) {
      throw new ZipPackagingError(
        `${caller}: entry '${entry.path}' has no writable data (got ${typeof entry.data}) - a JSON.stringify of an unserialisable value?`
      );
    }
  }
}

/**
 * Write `entries` into an uncompressed zip Blob (`application/zip`). An
 * empty list yields a valid, empty archive. A lazy entry is loaded when
 * the writer reaches it, after the entries before it are written.
 *
 * @throws {ZipPackagingError} when any path is unsafe or duplicated or any
 *   payload is not writable (checked before any bytes are written; a lazy
 *   payload is checked when it loads), or when a load or the writer fails
 *   mid-way (the half-built archive is abandoned).
 */
export async function packFilesAsZip(
  entries: readonly ZipEntrySource[],
  options: PackZipOptions = {}
): Promise<Blob> {
  assertSafeNewZipPaths(entries, 'packFilesAsZip');
  assertWritableZipData(
    entries.filter((e): e is ZipEntryInput => !isLazy(e)),
    'packFilesAsZip'
  );
  return writeStoreZip(entries, 'packFilesAsZip', options);
}

/**
 * The payload of `entry`, loading a lazy one; checked as the packer checks
 * payloads. A load that throws becomes a {@link ZipPackagingError} naming
 * the entry's path, with the original as `cause`.
 */
function payloadOf(
  entry: ZipEntrySource,
  caller: string
): ZipEntryInput['data'] {
  if (!isLazy(entry)) return entry.data;
  let data: ZipEntryInput['data'];
  try {
    data = entry.load();
  } catch (err) {
    throw new ZipPackagingError(
      `${caller}: loading entry '${entry.path}' failed: ${
        err instanceof Error ? err.message : String(err)
      }`,
      { cause: err }
    );
  }
  assertWritableZipData([{ path: entry.path, data }], caller);
  return data;
}

/**
 * The writer alone - NO validation. For callers that validated their own
 * inputs. The rebuild validates every new entry's PAYLOAD and checks them
 * for duplicates, but name-checks only the names it INVENTS, and those
 * under the archive's own convention: an archive that opened is re-emitted
 * as it is, whatever its entry names (M1 review #2, PR #438 review).
 *
 * @throws {ZipPackagingError} when the writer fails, or a lazy entry's
 *   load fails or yields no writable data (naming its path).
 */
export async function writeStoreZip(
  entries: readonly ZipEntrySource[],
  caller: string,
  options: PackZipOptions = {}
): Promise<Blob> {
  const writer = new ZipWriter(new SegmentedBlobWriter(), {
    level: STORE_LEVEL,
    ...(options.timeless
      ? { lastModDate: TIMELESS_DATE, extendedTimestamp: false }
      : {}),
  });
  try {
    for (const entry of entries) {
      await writer.add(entry.path, readerFor(payloadOf(entry, caller)));
    }
    return await writer.close();
  } catch (err) {
    if (err instanceof ZipPackagingError) throw err;
    throw new ZipPackagingError(
      `${caller}: writing the archive failed: ${
        err instanceof Error ? err.message : String(err)
      }`,
      { cause: err }
    );
  }
}
