/**
 * In-place ZIP appender built directly on the ZIP format (PKWARE APPNOTE):
 * reads the existing archive's central directory (including Zip64), checks for
 * unusual structures that require a full rebuild, and appends new store-mode
 * entries at the old central directory's offset via
 * `createWritable({ keepExistingData: true })` and `seek()`.
 *
 * Old local headers and compressed payloads are never read or rewritten, and
 * old central directory records are copied byte for byte before the new ones.
 * Any failure after opening the writable aborts it so the original file stays
 * unchanged.
 *
 * @see zip-append.ts.md
 */

import { createLogger } from '../utils/logger';
import { assertSafeZipEntryPaths } from './zip-entry-path.js';

const log = createLogger('ZipAppend');

const LFH_SIG = 0x04034b50;
const CDFH_SIG = 0x02014b50;
const EOCD_SIG = 0x06054b50;
const ZIP64_LOCATOR_SIG = 0x07064b50;
const ZIP64_EOCD_SIG = 0x06064b50;
const ZIP64_EXTRA_ID = 0x0001;

const EOCD_MIN_LEN = 22;
const MAX_COMMENT_LEN = 65535;
const ZIP64_LOCATOR_LEN = 20;
const ZIP64_EOCD_LEN = 56;
/** Bytes of the Zip64 end record up to and including its size field, which
 *  counts only the bytes after them (44 for the fixed record). */
const ZIP64_EOCD_SIZE_FIELD_END = 12;
const CDFH_FIXED_LEN = 46;
const LFH_FIXED_LEN = 30;

const U16_MAX = 0xffff;
const U32_MAX = 0xffffffff;
const FLAG_ENCRYPTED = 0x0001;
const FLAG_STRONG_ENCRYPTED = 0x0040;
const FLAG_UTF8 = 0x0800;
const METHOD_STORE = 0;
const METHOD_AES = 99;

/**
 * Directory caps for a recording's zip: one entry per image and per action,
 * so an hour-long recording needs far more than a downloaded tour. A
 * directory record is under 100 bytes, so 200 000 entries fit in 32 MiB.
 * The recorder reads picked zips under these same caps.
 */
export const ZIP_APPEND_DIRECTORY_LIMITS = {
  maxEntries: 200_000,
  maxDirectoryBytes: 32 * 1024 * 1024,
} as const;

const utf8Decoder = new TextDecoder('utf-8');
const utf8Encoder = new TextEncoder();

/** Why an archive cannot be appended in place and must fall back to a full rebuild. */
type ZipAppendFallbackReason =
  | 'unreadable-directory'
  | 'encrypted'
  | 'split-archive'
  | 'zip64-mismatch'
  | 'stale-file'
  | 'unsupported-writable';

/** Parsed central directory of an existing ZIP ready for in-place append. */
export interface ParsedZipDirectory {
  readonly kind: 'ok';
  readonly fileSize: number;
  /** `File.lastModified` of the inspected snapshot, or null when inspected from a plain Blob. */
  readonly fileLastModified: number | null;
  readonly cdOffset: number;
  readonly cdSize: number;
  readonly cdBytes: Uint8Array<ArrayBuffer>;
  /** Central directory records, directory records (`actions/`) included. */
  readonly entryCount: number;
  /** Records that are files, not directories: what a read-back that skips
   *  directories counts. */
  readonly fileEntryCount: number;
  /** Map from normalized entry path (no leading `./`) to unique uncompressed size (null on size conflict). */
  readonly entries: ReadonlyMap<string, number | null>;
  readonly isZip64: boolean;
}

export type InspectZipDirectoryResult =
  | ParsedZipDirectory
  | {
      readonly kind: 'fallback';
      readonly reason: ZipAppendFallbackReason;
      readonly message: string;
    };

/** One new entry to append to an existing ZIP (written in store mode). */
export interface ZipAppendEntry {
  readonly path: string;
  readonly size: number;
  read(): Promise<Blob>;
}

interface ZipAppendProgress {
  readonly filesDone: number;
  readonly filesTotal: number;
  readonly bytesDone: number;
}

export interface AppendEntriesOptions {
  readonly onProgress?: (progress: ZipAppendProgress) => void;
  /** Force Zip64 records even on small archives (used for tests). */
  readonly forceZip64?: boolean;
}

export type AppendEntriesResult =
  | {
      readonly kind: 'appended';
      readonly bytes: number;
      readonly fileCount: number;
      readonly appended: number;
    }
  | {
      readonly kind: 'fallback';
      readonly reason: ZipAppendFallbackReason;
      readonly message: string;
    };

interface FallbackResult {
  readonly kind: 'fallback';
  readonly reason: ZipAppendFallbackReason;
  readonly message: string;
}

function fallback(
  reason: ZipAppendFallbackReason,
  message: string
): FallbackResult {
  return { kind: 'fallback', reason, message };
}

function normalizePath(path: string): string {
  return path.startsWith('./') ? path.slice(2) : path;
}

function readU64Safe(view: DataView, offset: number): number | null {
  const big = view.getBigUint64(offset, true);
  return big > BigInt(Number.MAX_SAFE_INTEGER) ? null : Number(big);
}

/** Standard IEEE 802.3 CRC-32 table. */
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.byteLength; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(now = new Date()): { time: number; date: number } {
  const year = Math.max(1980, Math.min(2107, now.getUTCFullYear()));
  const month = now.getUTCMonth() + 1;
  const day = now.getUTCDate();
  const hours = now.getUTCHours();
  const minutes = now.getUTCMinutes();
  const seconds = Math.floor(now.getUTCSeconds() / 2);
  return {
    time: (hours << 11) | (minutes << 5) | seconds,
    date: ((year - 1980) << 9) | (month << 5) | day,
  };
}

interface EocdInfo {
  readonly eocdFileOffset: number;
  readonly diskNumber: number;
  readonly cdStartDisk: number;
  readonly diskEntries: number;
  readonly totalEntries: number;
  readonly cdSize: number;
  readonly cdOffset: number;
}

async function readTailEocd(
  file: Blob
): Promise<EocdInfo | 'ambiguous' | null> {
  if (file.size < EOCD_MIN_LEN) return null;
  const tailLen = Math.min(file.size, EOCD_MIN_LEN + MAX_COMMENT_LEN);
  const tailStart = file.size - tailLen;
  const tailBytes = new Uint8Array(
    await file.slice(tailStart, file.size).arrayBuffer()
  );
  const view = new DataView(
    tailBytes.buffer,
    tailBytes.byteOffset,
    tailBytes.byteLength
  );
  let found: EocdInfo | null = null;
  for (let i = tailBytes.byteLength - EOCD_MIN_LEN; i >= 0; i -= 1) {
    if (view.getUint32(i, true) !== EOCD_SIG) continue;
    const commentLen = view.getUint16(i + 20, true);
    if (i + EOCD_MIN_LEN + commentLen !== tailBytes.byteLength) continue;
    if (found !== null) return 'ambiguous';
    found = {
      eocdFileOffset: tailStart + i,
      diskNumber: view.getUint16(i + 4, true),
      cdStartDisk: view.getUint16(i + 6, true),
      diskEntries: view.getUint16(i + 8, true),
      totalEntries: view.getUint16(i + 10, true),
      cdSize: view.getUint32(i + 12, true),
      cdOffset: view.getUint32(i + 16, true),
    };
  }
  return found;
}

interface ResolvedBounds {
  readonly cdOffset: number;
  readonly cdSize: number;
  readonly entryCount: number;
  readonly directoryEndLimit: number;
  readonly isZip64: boolean;
}

interface Zip64LocatorInfo {
  readonly locatorDisk: number;
  readonly zip64EocdOffset: number;
  readonly totalDisks: number;
}

function hasEocdZip64Sentinel(eocd: EocdInfo): boolean {
  return (
    eocd.diskNumber === U16_MAX ||
    eocd.cdStartDisk === U16_MAX ||
    eocd.diskEntries === U16_MAX ||
    eocd.totalEntries === U16_MAX ||
    eocd.cdSize === U32_MAX ||
    eocd.cdOffset === U32_MAX
  );
}

async function readZip64Locator(
  file: Blob,
  eocdFileOffset: number
): Promise<Zip64LocatorInfo | FallbackResult | null> {
  if (eocdFileOffset < ZIP64_LOCATOR_LEN) return null;
  const locStart = eocdFileOffset - ZIP64_LOCATOR_LEN;
  const locView = new DataView(
    await file.slice(locStart, eocdFileOffset).arrayBuffer()
  );
  if (locView.getUint32(0, true) !== ZIP64_LOCATOR_SIG) return null;
  const zip64EocdOffset = readU64Safe(locView, 8);
  if (zip64EocdOffset === null) {
    return fallback('zip64-mismatch', 'Zip64 EOCD offset exceeds safe range');
  }
  return {
    locatorDisk: locView.getUint32(4, true),
    zip64EocdOffset,
    totalDisks: locView.getUint32(16, true),
  };
}

function eocdMatchesZip64(
  eocd: EocdInfo,
  z64: {
    disk: number;
    cdDisk: number;
    diskEntries: number;
    totalEntries: number;
    cdSize: number;
    cdOffset: number;
  }
): boolean {
  const checks: readonly [number, number, number][] = [
    [eocd.diskNumber, U16_MAX, z64.disk],
    [eocd.cdStartDisk, U16_MAX, z64.cdDisk],
    [eocd.diskEntries, U16_MAX, z64.diskEntries],
    [eocd.totalEntries, U16_MAX, z64.totalEntries],
    [eocd.cdSize, U32_MAX, z64.cdSize],
    [eocd.cdOffset, U32_MAX, z64.cdOffset],
  ];
  return checks.every(([std, max, val]) => std === max || std === val);
}

function parseZip64EocdFields(z64: DataView) {
  const recordSize = readU64Safe(z64, 4);
  const diskEntries = readU64Safe(z64, 24);
  const totalEntries = readU64Safe(z64, 32);
  const cdSize = readU64Safe(z64, 40);
  const cdOffset = readU64Safe(z64, 48);
  const vals = [recordSize, diskEntries, totalEntries, cdSize, cdOffset];
  if (vals.some((v) => v === null) || recordSize! < 44) return null;
  return {
    recordSize: recordSize!,
    disk: z64.getUint32(16, true),
    cdDisk: z64.getUint32(20, true),
    diskEntries: diskEntries!,
    totalEntries: totalEntries!,
    cdSize: cdSize!,
    cdOffset: cdOffset!,
  };
}

function isSingleDiskZip64(fields: {
  disk: number;
  cdDisk: number;
  diskEntries: number;
  totalEntries: number;
}): boolean {
  return (
    fields.disk === 0 &&
    fields.cdDisk === 0 &&
    fields.diskEntries === fields.totalEntries
  );
}

async function resolveZip64Bounds(
  file: Blob,
  eocd: EocdInfo,
  locator: Zip64LocatorInfo
): Promise<ResolvedBounds | FallbackResult> {
  if (locator.locatorDisk !== 0 || locator.totalDisks > 1) {
    return fallback(
      'split-archive',
      'Multi-disk Zip64 archives are not appended'
    );
  }
  const locStart = eocd.eocdFileOffset - ZIP64_LOCATOR_LEN;
  if (
    locator.zip64EocdOffset < 0 ||
    locator.zip64EocdOffset + ZIP64_EOCD_LEN > locStart
  ) {
    return fallback('zip64-mismatch', 'Zip64 EOCD offset is out of bounds');
  }
  const z64 = new DataView(
    await file
      .slice(locator.zip64EocdOffset, locator.zip64EocdOffset + ZIP64_EOCD_LEN)
      .arrayBuffer()
  );
  const fields =
    z64.getUint32(0, true) === ZIP64_EOCD_SIG
      ? parseZip64EocdFields(z64)
      : null;
  if (fields === null) {
    return fallback('zip64-mismatch', 'Zip64 EOCD header or field is invalid');
  }
  // The record's size field counts the bytes after its first 12; a record
  // that claims to run past the locator overlaps it. A writer that stores
  // the total length (56) instead lands here too, on purpose: such a zip
  // gets the full rebuild, never an append on a misread record.
  if (
    locator.zip64EocdOffset + ZIP64_EOCD_SIZE_FIELD_END + fields.recordSize >
    locStart
  ) {
    return fallback(
      'zip64-mismatch',
      'Zip64 EOCD record length runs past the Zip64 locator'
    );
  }
  if (!isSingleDiskZip64(fields)) {
    return fallback(
      'split-archive',
      'Multi-disk Zip64 archive cannot be appended'
    );
  }
  if (!eocdMatchesZip64(eocd, fields)) {
    return fallback(
      'zip64-mismatch',
      'Zip64 EOCD fields disagree with standard EOCD fields'
    );
  }
  return {
    cdOffset: fields.cdOffset,
    cdSize: fields.cdSize,
    entryCount: fields.totalEntries,
    directoryEndLimit: locator.zip64EocdOffset,
    isZip64: true,
  };
}

async function resolveDirectoryBounds(
  file: Blob,
  eocd: EocdInfo
): Promise<ResolvedBounds | FallbackResult> {
  const locator = await readZip64Locator(file, eocd.eocdFileOffset);
  if (locator !== null && 'kind' in locator) return locator;
  if (locator !== null) return resolveZip64Bounds(file, eocd, locator);
  if (hasEocdZip64Sentinel(eocd)) {
    return fallback(
      'zip64-mismatch',
      'EOCD carries Zip64 sentinels without a Zip64 locator'
    );
  }
  if (
    eocd.diskNumber !== 0 ||
    eocd.cdStartDisk !== 0 ||
    eocd.diskEntries !== eocd.totalEntries
  ) {
    return fallback(
      'split-archive',
      'Multi-disk ZIP archives are not appended'
    );
  }
  return {
    cdOffset: eocd.cdOffset,
    cdSize: eocd.cdSize,
    entryCount: eocd.totalEntries,
    directoryEndLimit: eocd.eocdFileOffset,
    isZip64: false,
  };
}

interface Zip64ExtraNeeds {
  readonly uncomp: boolean;
  readonly comp: boolean;
  readonly off: boolean;
  readonly disk: boolean;
}

function findZip64ExtraBlock(extra: Uint8Array): DataView | null {
  const view = new DataView(extra.buffer, extra.byteOffset, extra.byteLength);
  let pos = 0;
  while (pos + 4 <= extra.byteLength) {
    const id = view.getUint16(pos, true);
    const len = view.getUint16(pos + 2, true);
    pos += 4;
    if (pos + len > extra.byteLength) return null;
    if (id === ZIP64_EXTRA_ID) {
      return new DataView(extra.buffer, extra.byteOffset + pos, len);
    }
    pos += len;
  }
  return null;
}

function readZip64U64Slot(
  block: DataView,
  cur: number,
  needed: boolean
):
  | { readonly ok: true; readonly val?: number; readonly next: number }
  | { readonly ok: false } {
  if (!needed) return { ok: true, next: cur };
  const val = readU64Safe(block, cur);
  return val === null ? { ok: false } : { ok: true, val, next: cur + 8 };
}

function parseZip64ExtraFields(
  extra: Uint8Array,
  needs: Zip64ExtraNeeds
):
  | {
      ok: true;
      uncompressedSize: number | undefined;
      compressedSize: number | undefined;
      localHeaderOffset: number | undefined;
      diskStart: number | undefined;
    }
  | { ok: false } {
  const block = findZip64ExtraBlock(extra);
  if (block === null) return { ok: false };
  const u64Count =
    Number(needs.uncomp) + Number(needs.comp) + Number(needs.off);
  const neededBytes = u64Count * 8 + (needs.disk ? 4 : 0);
  if (block.byteLength < neededBytes) return { ok: false };

  const u = readZip64U64Slot(block, 0, needs.uncomp);
  if (!u.ok) return { ok: false };
  const c = readZip64U64Slot(block, u.next, needs.comp);
  if (!c.ok) return { ok: false };
  const o = readZip64U64Slot(block, c.next, needs.off);
  if (!o.ok) return { ok: false };
  const diskStart = needs.disk ? block.getUint32(o.next, true) : undefined;
  return {
    ok: true,
    uncompressedSize: u.val,
    compressedSize: c.val,
    localHeaderOffset: o.val,
    diskStart,
  };
}

/** What one central directory record says about its entry's size and place. */
interface EntryPlacement {
  readonly uncompressedSize: number;
  readonly compressedSize: number;
  readonly localHeaderOffset: number;
  readonly diskStart: number;
}

function resolveEntrySizes(
  cdBytes: Uint8Array,
  view: DataView,
  pos: number,
  nameLen: number,
  extraLen: number
): EntryPlacement | FallbackResult {
  const comp32 = view.getUint32(pos + 20, true);
  const uncomp32 = view.getUint32(pos + 24, true);
  const disk16 = view.getUint16(pos + 34, true);
  const offset32 = view.getUint32(pos + 42, true);
  const needs: Zip64ExtraNeeds = {
    uncomp: uncomp32 === U32_MAX,
    comp: comp32 === U32_MAX,
    off: offset32 === U32_MAX,
    disk: disk16 === U16_MAX,
  };
  if (!needs.uncomp && !needs.comp && !needs.off && !needs.disk) {
    return {
      uncompressedSize: uncomp32,
      compressedSize: comp32,
      localHeaderOffset: offset32,
      diskStart: disk16,
    };
  }
  const extra = cdBytes.subarray(
    pos + CDFH_FIXED_LEN + nameLen,
    pos + CDFH_FIXED_LEN + nameLen + extraLen
  );
  const parsed = parseZip64ExtraFields(extra, needs);
  if (!parsed.ok) {
    return fallback(
      'zip64-mismatch',
      'Missing or truncated Zip64 extra field in central directory'
    );
  }
  return {
    uncompressedSize: parsed.uncompressedSize ?? uncomp32,
    compressedSize: parsed.compressedSize ?? comp32,
    localHeaderOffset: parsed.localHeaderOffset ?? offset32,
    diskStart: parsed.diskStart ?? disk16,
  };
}

/**
 * Refuse an entry that lies on another disk, or whose local header and data
 * do not end before the central directory: the append overwrites everything
 * from the directory on, so such an entry's data would be lost while its
 * record is copied unchanged. The local extra field is not counted; it only
 * moves the true end later, so a well-formed zip always passes.
 */
function placementFallback(
  placement: EntryPlacement,
  nameLen: number,
  cdOffset: number
): FallbackResult | null {
  if (placement.diskStart !== 0) {
    return fallback(
      'split-archive',
      'Central directory entry spans another disk'
    );
  }
  const dataEnd =
    placement.localHeaderOffset +
    LFH_FIXED_LEN +
    nameLen +
    placement.compressedSize;
  if (dataEnd > cdOffset) {
    return fallback(
      'unreadable-directory',
      'Entry header or data reaches the central directory'
    );
  }
  return null;
}

/** Entry sizes collected while parsing, plus the count of file records. */
interface DirectoryTally {
  readonly entries: Map<string, number | null>;
  files: number;
}

function recordEntrySize(
  tally: DirectoryTally,
  path: string,
  size: number
): void {
  if (path.endsWith('/')) return;
  tally.files += 1;
  const prev = tally.entries.get(path);
  tally.entries.set(path, prev === undefined || prev === size ? size : null);
}

function decodeEntryName(nameBytes: Uint8Array, flags: number): string | null {
  if ((flags & FLAG_UTF8) === 0) {
    for (let i = 0; i < nameBytes.byteLength; i += 1) {
      if (nameBytes[i]! >= 0x80) return null;
    }
  }
  return normalizePath(utf8Decoder.decode(nameBytes));
}

function parseCentralDirectoryEntry(
  cdBytes: Uint8Array,
  view: DataView,
  pos: number,
  cdOffset: number,
  tally: DirectoryTally
): number | FallbackResult {
  if (
    pos + CDFH_FIXED_LEN > cdBytes.byteLength ||
    view.getUint32(pos, true) !== CDFH_SIG
  ) {
    return fallback(
      'unreadable-directory',
      'Invalid or truncated central directory entry'
    );
  }
  const flags = view.getUint16(pos + 8, true);
  const method = view.getUint16(pos + 10, true);
  if (
    (flags & (FLAG_ENCRYPTED | FLAG_STRONG_ENCRYPTED)) !== 0 ||
    method === METHOD_AES
  ) {
    return fallback('encrypted', 'Encrypted ZIP entries cannot be appended');
  }
  const nameLen = view.getUint16(pos + 28, true);
  const extraLen = view.getUint16(pos + 30, true);
  const commentLen = view.getUint16(pos + 32, true);
  const nextPos = pos + CDFH_FIXED_LEN + nameLen + extraLen + commentLen;
  if (nextPos > cdBytes.byteLength) {
    return fallback(
      'unreadable-directory',
      'Central directory entry overflows'
    );
  }
  const sizes = resolveEntrySizes(cdBytes, view, pos, nameLen, extraLen);
  if ('kind' in sizes) return sizes;
  const refused = placementFallback(sizes, nameLen, cdOffset);
  if (refused !== null) return refused;
  const path = decodeEntryName(
    cdBytes.subarray(pos + CDFH_FIXED_LEN, pos + CDFH_FIXED_LEN + nameLen),
    flags
  );
  if (path === null) {
    return fallback(
      'unreadable-directory',
      'Non-ASCII CP437 entry filename cannot be appended safely'
    );
  }
  recordEntrySize(tally, path, sizes.uncompressedSize);
  return nextPos;
}

function areBoundsValid(bounds: ResolvedBounds): boolean {
  return (
    bounds.entryCount <= ZIP_APPEND_DIRECTORY_LIMITS.maxEntries &&
    bounds.cdSize <= ZIP_APPEND_DIRECTORY_LIMITS.maxDirectoryBytes &&
    bounds.cdOffset >= 0 &&
    bounds.cdSize >= 0 &&
    bounds.cdOffset + bounds.cdSize <= bounds.directoryEndLimit
  );
}

function fileLastModifiedOf(file: Blob): number | null {
  const lastModified = (file as { readonly lastModified?: unknown })
    .lastModified;
  return typeof lastModified === 'number' && Number.isFinite(lastModified)
    ? lastModified
    : null;
}

/**
 * Inspect an existing ZIP archive's central directory without inflating any
 * entry. Returns either the raw central directory bytes and normalized entry
 * size map, or a typed fallback reason.
 */
export async function inspectZipDirectory(
  file: Blob
): Promise<InspectZipDirectoryResult> {
  const eocd = await readTailEocd(file);
  if (eocd === null || eocd === 'ambiguous') {
    return fallback(
      'unreadable-directory',
      eocd === 'ambiguous'
        ? 'Ambiguous end-of-central-directory records in archive tail'
        : 'End-of-central-directory record not found'
    );
  }
  const bounds = await resolveDirectoryBounds(file, eocd);
  if ('kind' in bounds) return bounds;
  if (!areBoundsValid(bounds)) {
    return fallback(
      'unreadable-directory',
      'Central directory bounds invalid or exceed safety caps'
    );
  }

  const cdBytes = new Uint8Array(
    await file
      .slice(bounds.cdOffset, bounds.cdOffset + bounds.cdSize)
      .arrayBuffer()
  );
  const view = new DataView(
    cdBytes.buffer,
    cdBytes.byteOffset,
    cdBytes.byteLength
  );
  const tally: DirectoryTally = { entries: new Map(), files: 0 };
  let pos = 0;
  for (let i = 0; i < bounds.entryCount; i += 1) {
    const next = parseCentralDirectoryEntry(
      cdBytes,
      view,
      pos,
      bounds.cdOffset,
      tally
    );
    if (typeof next !== 'number') return next;
    pos = next;
  }
  if (pos !== cdBytes.byteLength) {
    return fallback(
      'unreadable-directory',
      'Trailing bytes after central directory entries'
    );
  }

  return {
    kind: 'ok',
    fileSize: file.size,
    fileLastModified: fileLastModifiedOf(file),
    cdOffset: bounds.cdOffset,
    cdSize: bounds.cdSize,
    cdBytes,
    entryCount: bounds.entryCount,
    fileEntryCount: tally.files,
    entries: tally.entries,
    isZip64: bounds.isZip64,
  };
}

function buildLocalHeader(
  nameBytes: Uint8Array,
  size: number,
  crc: number,
  dos: { time: number; date: number },
  useZip64: boolean
): Uint8Array<ArrayBuffer> {
  const extraLen = useZip64 ? 20 : 0;
  const header = new Uint8Array(
    LFH_FIXED_LEN + nameBytes.byteLength + extraLen
  );
  const view = new DataView(header.buffer);
  view.setUint32(0, LFH_SIG, true);
  view.setUint16(4, useZip64 ? 45 : 20, true);
  view.setUint16(6, FLAG_UTF8, true);
  view.setUint16(8, METHOD_STORE, true);
  view.setUint16(10, dos.time, true);
  view.setUint16(12, dos.date, true);
  view.setUint32(14, crc, true);
  view.setUint32(18, useZip64 ? U32_MAX : size, true);
  view.setUint32(22, useZip64 ? U32_MAX : size, true);
  view.setUint16(26, nameBytes.byteLength, true);
  view.setUint16(28, extraLen, true);
  header.set(nameBytes, LFH_FIXED_LEN);
  if (useZip64) {
    const extraOff = LFH_FIXED_LEN + nameBytes.byteLength;
    view.setUint16(extraOff, ZIP64_EXTRA_ID, true);
    view.setUint16(extraOff + 2, 16, true);
    view.setBigUint64(extraOff + 4, BigInt(size), true);
    view.setBigUint64(extraOff + 12, BigInt(size), true);
  }
  return header;
}

function buildCentralZip64Extra(
  size: number,
  localOffset: number,
  needSize64: boolean,
  needOff64: boolean
): Uint8Array<ArrayBuffer> {
  const payloadLen = (needSize64 ? 16 : 0) + (needOff64 ? 8 : 0);
  if (payloadLen === 0) return new Uint8Array(0);
  const extra = new Uint8Array(4 + payloadLen);
  const view = new DataView(extra.buffer);
  view.setUint16(0, ZIP64_EXTRA_ID, true);
  view.setUint16(2, payloadLen, true);
  let cur = 4;
  if (needSize64) {
    view.setBigUint64(cur, BigInt(size), true);
    view.setBigUint64(cur + 8, BigInt(size), true);
    cur += 16;
  }
  if (needOff64) {
    view.setBigUint64(cur, BigInt(localOffset), true);
  }
  return extra;
}

function buildCentralHeader(
  nameBytes: Uint8Array,
  size: number,
  crc: number,
  localOffset: number,
  dos: { time: number; date: number },
  useZip64: boolean
): Uint8Array<ArrayBuffer> {
  const needSize64 = useZip64 || size >= U32_MAX;
  const needOff64 = useZip64 || localOffset >= U32_MAX;
  const extra = buildCentralZip64Extra(
    size,
    localOffset,
    needSize64,
    needOff64
  );
  const header = new Uint8Array(
    CDFH_FIXED_LEN + nameBytes.byteLength + extra.byteLength
  );
  const view = new DataView(header.buffer);
  const version = extra.byteLength > 0 ? 45 : 20;
  view.setUint32(0, CDFH_SIG, true);
  view.setUint16(4, version, true);
  view.setUint16(6, version, true);
  view.setUint16(8, FLAG_UTF8, true);
  view.setUint16(10, METHOD_STORE, true);
  view.setUint16(12, dos.time, true);
  view.setUint16(14, dos.date, true);
  view.setUint32(16, crc, true);
  view.setUint32(20, needSize64 ? U32_MAX : size, true);
  view.setUint32(24, needSize64 ? U32_MAX : size, true);
  view.setUint16(28, nameBytes.byteLength, true);
  view.setUint16(30, extra.byteLength, true);
  view.setUint32(42, needOff64 ? U32_MAX : localOffset, true);
  header.set(nameBytes, CDFH_FIXED_LEN);
  if (extra.byteLength > 0) {
    header.set(extra, CDFH_FIXED_LEN + nameBytes.byteLength);
  }
  return header;
}

function writeZip64EndSection(
  view: DataView,
  totalEntries: number,
  cdSize: number,
  cdOffset: number
): number {
  const zip64EocdOffset = cdOffset + cdSize;
  view.setUint32(0, ZIP64_EOCD_SIG, true);
  view.setBigUint64(
    4,
    BigInt(ZIP64_EOCD_LEN - ZIP64_EOCD_SIZE_FIELD_END),
    true
  );
  view.setUint16(12, 45, true);
  view.setUint16(14, 45, true);
  view.setBigUint64(24, BigInt(totalEntries), true);
  view.setBigUint64(32, BigInt(totalEntries), true);
  view.setBigUint64(40, BigInt(cdSize), true);
  view.setBigUint64(48, BigInt(cdOffset), true);

  const locOff = ZIP64_EOCD_LEN;
  view.setUint32(locOff, ZIP64_LOCATOR_SIG, true);
  view.setBigUint64(locOff + 8, BigInt(zip64EocdOffset), true);
  view.setUint32(locOff + 16, 1, true);
  return ZIP64_EOCD_LEN + ZIP64_LOCATOR_LEN;
}

function buildEndRecords(
  totalEntries: number,
  cdSize: number,
  cdOffset: number,
  useZip64: boolean
): Uint8Array<ArrayBuffer> {
  const needsZip64 =
    useZip64 ||
    totalEntries >= U16_MAX ||
    cdSize >= U32_MAX ||
    cdOffset >= U32_MAX;
  const totalLen = needsZip64
    ? ZIP64_EOCD_LEN + ZIP64_LOCATOR_LEN + EOCD_MIN_LEN
    : EOCD_MIN_LEN;
  const out = new Uint8Array(totalLen);
  const view = new DataView(out.buffer);
  const pos = needsZip64
    ? writeZip64EndSection(view, totalEntries, cdSize, cdOffset)
    : 0;
  const eocdEntries = needsZip64 ? U16_MAX : totalEntries;
  view.setUint32(pos, EOCD_SIG, true);
  view.setUint16(pos + 8, eocdEntries, true);
  view.setUint16(pos + 10, eocdEntries, true);
  view.setUint32(pos + 12, needsZip64 ? U32_MAX : cdSize, true);
  view.setUint32(pos + 16, needsZip64 ? U32_MAX : cdOffset, true);
  return out;
}

/** The file as it was inspected: what is checked again right before a write. */
export interface ZipFileSnapshot {
  readonly fileSize: number;
  /** Null for a plain Blob, which has no `lastModified`: then only the size
   *  is compared, and a same-size replacement goes unnoticed. */
  readonly fileLastModified: number | null;
}

/**
 * A `stale-file` fallback when the handle's file no longer has the
 * snapshot's size and `lastModified` (or cannot be read), else null. A
 * writer that replaced the file since the inspection may have put another
 * archive there, which a write based on the old snapshot would damage.
 */
export async function verifyZipFileSnapshot(
  fileHandle: FileSystemFileHandle,
  snapshot: ZipFileSnapshot
): Promise<FallbackResult | null> {
  let current: File;
  try {
    current = await fileHandle.getFile();
  } catch (err) {
    return fallback(
      'stale-file',
      `Could not re-read the file: ${err instanceof Error ? err.message : String(err)}`
    );
  }
  const sizeChanged = current.size !== snapshot.fileSize;
  const modifiedChanged =
    snapshot.fileLastModified !== null &&
    current.lastModified !== snapshot.fileLastModified;
  if (sizeChanged || modifiedChanged) {
    return fallback(
      'stale-file',
      `File changed since inspection (size ${snapshot.fileSize} -> ${current.size}, lastModified ${snapshot.fileLastModified ?? 'not recorded'} -> ${current.lastModified})`
    );
  }
  return null;
}

async function openSeekableWritable(
  fileHandle: FileSystemFileHandle,
  dir: ParsedZipDirectory
): Promise<FileSystemWritableFileStream | FallbackResult> {
  let writable: FileSystemWritableFileStream;
  try {
    writable = await fileHandle.createWritable({ keepExistingData: true });
  } catch (err) {
    return fallback(
      'unsupported-writable',
      `createWritable({ keepExistingData: true }) failed: ${err instanceof Error ? err.message : String(err)}`
    );
  }
  if (typeof writable.seek !== 'function') {
    await writable.abort().catch(() => {});
    return fallback(
      'unsupported-writable',
      'FileSystemWritableFileStream.seek is unavailable'
    );
  }
  if (typeof writable.truncate !== 'function') {
    // The new archive can be shorter than the old file (a long old archive
    // comment); without truncate the old end record would stay in the tail.
    await writable.abort().catch(() => {});
    return fallback(
      'unsupported-writable',
      'FileSystemWritableFileStream.truncate is unavailable'
    );
  }
  const stale = await verifyZipFileSnapshot(fileHandle, dir);
  if (stale !== null) {
    await writable.abort().catch(() => {});
    return stale;
  }
  try {
    await writable.seek(dir.cdOffset);
  } catch (err) {
    await writable.abort().catch(() => {});
    return fallback(
      'unsupported-writable',
      `seek(${dir.cdOffset}) failed: ${err instanceof Error ? err.message : String(err)}`
    );
  }
  return writable;
}

async function writeNewEntries(
  writable: FileSystemWritableFileStream,
  newEntries: readonly ZipAppendEntry[],
  startOffset: number,
  options: AppendEntriesOptions
): Promise<{
  readonly nextOffset: number;
  readonly cdChunks: Uint8Array<ArrayBuffer>[];
}> {
  const dos = dosDateTime();
  const forceZip64 = options.forceZip64 === true;
  const cdChunks: Uint8Array<ArrayBuffer>[] = [];
  let currentOffset = startOffset;
  let bytesDone = 0;

  for (let i = 0; i < newEntries.length; i += 1) {
    const entry = newEntries[i]!;
    const data = new Uint8Array(await (await entry.read()).arrayBuffer());
    const nameBytes = utf8Encoder.encode(entry.path);
    const entryCrc = crc32(data);
    const lfh = buildLocalHeader(
      nameBytes,
      data.byteLength,
      entryCrc,
      dos,
      forceZip64 || data.byteLength >= U32_MAX
    );
    const cdfh = buildCentralHeader(
      nameBytes,
      data.byteLength,
      entryCrc,
      currentOffset,
      dos,
      forceZip64
    );
    await writable.write(lfh);
    if (data.byteLength > 0) await writable.write(data);
    currentOffset += lfh.byteLength + data.byteLength;
    cdChunks.push(cdfh);
    bytesDone += data.byteLength;
    try {
      options.onProgress?.({
        filesDone: i + 1,
        filesTotal: newEntries.length,
        bytesDone,
      });
    } catch (err) {
      // A display error must not abort a write that is going well.
      log.warn(
        'ZIP append progress listener threw; the append continues:',
        err
      );
    }
  }
  return { nextOffset: currentOffset, cdChunks };
}

async function writeUpdatedDirectoryAndClose(
  writable: FileSystemWritableFileStream,
  dir: ParsedZipDirectory,
  cdChunks: readonly Uint8Array<ArrayBuffer>[],
  cdOffset: number,
  useZip64: boolean
): Promise<{ readonly bytes: number; readonly fileCount: number }> {
  let newCdSize = dir.cdBytes.byteLength;
  if (dir.cdBytes.byteLength > 0) await writable.write(dir.cdBytes);
  for (const chunk of cdChunks) {
    await writable.write(chunk);
    newCdSize += chunk.byteLength;
  }
  const totalEntries = dir.entryCount + cdChunks.length;
  const endRecords = buildEndRecords(
    totalEntries,
    newCdSize,
    cdOffset,
    useZip64
  );
  await writable.write(endRecords);

  const totalBytes = cdOffset + newCdSize + endRecords.byteLength;
  if (totalBytes < dir.fileSize) await writable.truncate(totalBytes);
  await writable.close();
  return {
    bytes: totalBytes,
    fileCount: dir.fileEntryCount + cdChunks.length,
  };
}

/** Both headers store a name's length in 16 bits: throw before any write
 *  when a name's UTF-8 bytes do not fit. */
function assertNameLengthsFit(newEntries: readonly ZipAppendEntry[]): void {
  for (const entry of newEntries) {
    if (utf8Encoder.encode(entry.path).byteLength > U16_MAX) {
      throw new Error(
        `zip entry name is longer than ${U16_MAX} bytes: ${entry.path.slice(0, 64)}...`
      );
    }
  }
}

function projectedDirectoryExceedsCaps(
  dir: ParsedZipDirectory,
  newEntries: readonly ZipAppendEntry[],
  forceZip64: boolean
): boolean {
  if (
    dir.entryCount + newEntries.length >
    ZIP_APPEND_DIRECTORY_LIMITS.maxEntries
  ) {
    return true;
  }
  let projectedBytes = dir.cdSize;
  for (const entry of newEntries) {
    const nameLen = utf8Encoder.encode(entry.path).byteLength;
    const extraLen = forceZip64 || entry.size >= U32_MAX ? 28 : 0;
    projectedBytes += CDFH_FIXED_LEN + nameLen + extraLen;
    if (projectedBytes > ZIP_APPEND_DIRECTORY_LIMITS.maxDirectoryBytes) {
      return true;
    }
  }
  return false;
}

/**
 * Append `newEntries` in place to `fileHandle` starting at `dir.cdOffset`,
 * copying old central directory records byte for byte and writing updated end
 * records.
 *
 * Returns `{ kind: 'fallback', reason: 'unsupported-writable', message }` if
 * the browser refuses `createWritable({ keepExistingData: true })` or
 * `seek()`, or the writable has no `truncate()`.
 * Any later write error aborts the writable and rethrows so the caller knows
 * the write failed and the original file is unchanged.
 */
export async function appendEntriesToZipFile(
  fileHandle: FileSystemFileHandle,
  dir: ParsedZipDirectory,
  newEntries: readonly ZipAppendEntry[],
  options: AppendEntriesOptions = {}
): Promise<AppendEntriesResult> {
  if (newEntries.length === 0) {
    // Nothing to write, but the caller takes this answer as proof that the
    // file on disk is complete, so it must still be the inspected file.
    const stale = await verifyZipFileSnapshot(fileHandle, dir);
    if (stale !== null) return stale;
    return {
      kind: 'appended',
      bytes: dir.fileSize,
      fileCount: dir.fileEntryCount,
      appended: 0,
    };
  }
  assertSafeZipEntryPaths(newEntries.map((e) => e.path));
  assertNameLengthsFit(newEntries);
  if (
    projectedDirectoryExceedsCaps(dir, newEntries, options.forceZip64 === true)
  ) {
    return fallback(
      'unreadable-directory',
      'Appended central directory would exceed safety caps'
    );
  }

  const opened = await openSeekableWritable(fileHandle, dir);
  if ('kind' in opened) return opened;

  try {
    const { nextOffset, cdChunks } = await writeNewEntries(
      opened,
      newEntries,
      dir.cdOffset,
      options
    );
    const { bytes, fileCount } = await writeUpdatedDirectoryAndClose(
      opened,
      dir,
      cdChunks,
      nextOffset,
      dir.isZip64 || options.forceZip64 === true
    );
    return { kind: 'appended', bytes, fileCount, appended: newEntries.length };
  } catch (err) {
    await opened.abort().catch(() => {});
    throw err instanceof Error ? err : new Error(String(err));
  }
}
