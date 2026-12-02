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

import { assertSafeZipEntryPaths } from './zip-entry-path.js';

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
const CDFH_FIXED_LEN = 46;
const LFH_FIXED_LEN = 30;

const U16_MAX = 0xffff;
const U32_MAX = 0xffffffff;
const FLAG_ENCRYPTED = 0x0001;
const FLAG_STRONG_ENCRYPTED = 0x0040;
const FLAG_UTF8 = 0x0800;
const METHOD_STORE = 0;
const METHOD_AES = 99;

/** Directory caps aligned with recording zips (up to 200 000 entries / 32 MiB). */
const MAX_DIRECTORY_ENTRIES = 200_000;
const MAX_DIRECTORY_BYTES = 32 * 1024 * 1024;

const utf8Decoder = new TextDecoder('utf-8');
const utf8Encoder = new TextEncoder();

/** Why an archive cannot be appended in place and must fall back to a full rebuild. */
export type ZipAppendFallbackReason =
  | 'unreadable-directory'
  | 'encrypted'
  | 'split-archive'
  | 'zip64-mismatch'
  | 'unsupported-writable';

/** Parsed central directory of an existing ZIP ready for in-place append. */
export interface ParsedZipDirectory {
  readonly kind: 'ok';
  readonly fileSize: number;
  readonly cdOffset: number;
  readonly cdSize: number;
  readonly cdBytes: Uint8Array<ArrayBuffer>;
  readonly entryCount: number;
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

export interface ZipAppendProgress {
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

function fallback(
  reason: ZipAppendFallbackReason,
  message: string
): { readonly kind: 'fallback'; readonly reason: ZipAppendFallbackReason; readonly message: string } {
  return { kind: 'fallback', reason, message };
}

function normalizePath(path: string): string {
  return path.startsWith('./') ? path.slice(2) : path;
}

function readU64Safe(view: DataView, offset: number): number | null {
  const big = view.getBigUint64(offset, true);
  if (big > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(big);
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

async function readTailEocd(file: Blob): Promise<EocdInfo | null> {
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
  for (let i = tailBytes.byteLength - EOCD_MIN_LEN; i >= 0; i -= 1) {
    if (view.getUint32(i, true) !== EOCD_SIG) continue;
    const commentLen = view.getUint16(i + 20, true);
    if (i + EOCD_MIN_LEN + commentLen !== tailBytes.byteLength) continue;
    return {
      eocdFileOffset: tailStart + i,
      diskNumber: view.getUint16(i + 4, true),
      cdStartDisk: view.getUint16(i + 6, true),
      diskEntries: view.getUint16(i + 8, true),
      totalEntries: view.getUint16(i + 10, true),
      cdSize: view.getUint32(i + 12, true),
      cdOffset: view.getUint32(i + 16, true),
    };
  }
  return null;
}

interface ResolvedBounds {
  readonly cdOffset: number;
  readonly cdSize: number;
  readonly entryCount: number;
  readonly directoryEndLimit: number;
  readonly isZip64: boolean;
}

async function resolveDirectoryBounds(
  file: Blob,
  eocd: EocdInfo
): Promise<ResolvedBounds | ReturnType<typeof fallback>> {
  const hasSentinel =
    eocd.diskNumber === U16_MAX ||
    eocd.cdStartDisk === U16_MAX ||
    eocd.diskEntries === U16_MAX ||
    eocd.totalEntries === U16_MAX ||
    eocd.cdSize === U32_MAX ||
    eocd.cdOffset === U32_MAX;

  let hasLocator = false;
  let locatorDisk = 0;
  let zip64EocdOffset = 0;
  let totalDisks = 1;
  if (eocd.eocdFileOffset >= ZIP64_LOCATOR_LEN) {
    const locStart = eocd.eocdFileOffset - ZIP64_LOCATOR_LEN;
    const locBuf = await file
      .slice(locStart, eocd.eocdFileOffset)
      .arrayBuffer();
    const locView = new DataView(locBuf);
    if (locView.getUint32(0, true) === ZIP64_LOCATOR_SIG) {
      hasLocator = true;
      locatorDisk = locView.getUint32(4, true);
      const off = readU64Safe(locView, 8);
      totalDisks = locView.getUint32(16, true);
      if (off === null) {
        return fallback('zip64-mismatch', 'Zip64 EOCD offset exceeds safe range');
      }
      zip64EocdOffset = off;
    }
  }

  if (hasSentinel && !hasLocator) {
    return fallback(
      'zip64-mismatch',
      'EOCD carries Zip64 sentinels without a Zip64 locator'
    );
  }

  if (!hasLocator) {
    if (
      eocd.diskNumber !== 0 ||
      eocd.cdStartDisk !== 0 ||
      eocd.diskEntries !== eocd.totalEntries
    ) {
      return fallback('split-archive', 'Multi-disk ZIP archives are not appended');
    }
    return {
      cdOffset: eocd.cdOffset,
      cdSize: eocd.cdSize,
      entryCount: eocd.totalEntries,
      directoryEndLimit: eocd.eocdFileOffset,
      isZip64: false,
    };
  }

  if (locatorDisk !== 0 || totalDisks > 1) {
    return fallback('split-archive', 'Multi-disk Zip64 archives are not appended');
  }
  const locStart = eocd.eocdFileOffset - ZIP64_LOCATOR_LEN;
  if (zip64EocdOffset < 0 || zip64EocdOffset + ZIP64_EOCD_LEN > locStart) {
    return fallback('zip64-mismatch', 'Zip64 EOCD offset is out of bounds');
  }
  const z64Buf = await file
    .slice(zip64EocdOffset, zip64EocdOffset + ZIP64_EOCD_LEN)
    .arrayBuffer();
  const z64 = new DataView(z64Buf);
  if (z64.getUint32(0, true) !== ZIP64_EOCD_SIG) {
    return fallback('zip64-mismatch', 'Zip64 EOCD signature not found');
  }
  const z64RecordSize = readU64Safe(z64, 4);
  if (z64RecordSize === null || z64RecordSize < 44) {
    return fallback('zip64-mismatch', 'Zip64 EOCD record size is invalid');
  }
  const z64Disk = z64.getUint32(16, true);
  const z64CdDisk = z64.getUint32(20, true);
  const z64DiskEntries = readU64Safe(z64, 24);
  const z64TotalEntries = readU64Safe(z64, 32);
  const z64CdSize = readU64Safe(z64, 40);
  const z64CdOffset = readU64Safe(z64, 48);
  if (
    z64DiskEntries === null ||
    z64TotalEntries === null ||
    z64CdSize === null ||
    z64CdOffset === null
  ) {
    return fallback('zip64-mismatch', 'Zip64 directory field exceeds safe range');
  }
  if (z64Disk !== 0 || z64CdDisk !== 0 || z64DiskEntries !== z64TotalEntries) {
    return fallback('split-archive', 'Multi-disk Zip64 archive cannot be appended');
  }
  if (
    (eocd.diskNumber !== U16_MAX && eocd.diskNumber !== z64Disk) ||
    (eocd.cdStartDisk !== U16_MAX && eocd.cdStartDisk !== z64CdDisk) ||
    (eocd.totalEntries !== U16_MAX && eocd.totalEntries !== z64TotalEntries) ||
    (eocd.cdSize !== U32_MAX && eocd.cdSize !== z64CdSize) ||
    (eocd.cdOffset !== U32_MAX && eocd.cdOffset !== z64CdOffset)
  ) {
    return fallback(
      'zip64-mismatch',
      'Zip64 EOCD fields disagree with standard EOCD fields'
    );
  }
  return {
    cdOffset: z64CdOffset,
    cdSize: z64CdSize,
    entryCount: z64TotalEntries,
    directoryEndLimit: zip64EocdOffset,
    isZip64: true,
  };
}

function readZip64ExtraUncompressedSize(
  extra: Uint8Array,
  needsUncompressed: boolean,
  needsCompressed: boolean,
  needsOffset: boolean,
  needsDisk: boolean
): { ok: true; uncompressedSize?: number; diskStart?: number } | { ok: false } {
  const view = new DataView(extra.buffer, extra.byteOffset, extra.byteLength);
  let pos = 0;
  while (pos + 4 <= extra.byteLength) {
    const id = view.getUint16(pos, true);
    const len = view.getUint16(pos + 2, true);
    pos += 4;
    if (pos + len > extra.byteLength) return { ok: false };
    if (id === ZIP64_EXTRA_ID) {
      let cur = pos;
      let uncompressedSize: number | undefined;
      let diskStart: number | undefined;
      if (needsUncompressed) {
        if (cur + 8 > pos + len) return { ok: false };
        const val = readU64Safe(view, cur);
        if (val === null) return { ok: false };
        uncompressedSize = val;
        cur += 8;
      }
      if (needsCompressed) {
        if (cur + 8 > pos + len) return { ok: false };
        if (readU64Safe(view, cur) === null) return { ok: false };
        cur += 8;
      }
      if (needsOffset) {
        if (cur + 8 > pos + len) return { ok: false };
        if (readU64Safe(view, cur) === null) return { ok: false };
        cur += 8;
      }
      if (needsDisk) {
        if (cur + 4 > pos + len) return { ok: false };
        diskStart = view.getUint32(cur, true);
      }
      return {
        ok: true,
        ...(uncompressedSize !== undefined ? { uncompressedSize } : {}),
        ...(diskStart !== undefined ? { diskStart } : {}),
      };
    }
    pos += len;
  }
  return { ok: false };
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
  if (eocd === null) {
    return fallback(
      'unreadable-directory',
      'End-of-central-directory record not found'
    );
  }
  const bounds = await resolveDirectoryBounds(file, eocd);
  if ('kind' in bounds) return bounds;

  if (
    bounds.entryCount > MAX_DIRECTORY_ENTRIES ||
    bounds.cdSize > MAX_DIRECTORY_BYTES
  ) {
    return fallback(
      'unreadable-directory',
      'Central directory exceeds safety caps'
    );
  }
  if (
    bounds.cdOffset < 0 ||
    bounds.cdSize < 0 ||
    bounds.cdOffset + bounds.cdSize > bounds.directoryEndLimit
  ) {
    return fallback(
      'unreadable-directory',
      'Central directory bounds overlap archive end records'
    );
  }

  const cdBytes = new Uint8Array(
    await file.slice(bounds.cdOffset, bounds.cdOffset + bounds.cdSize).arrayBuffer()
  );
  const view = new DataView(
    cdBytes.buffer,
    cdBytes.byteOffset,
    cdBytes.byteLength
  );
  const entries = new Map<string, number | null>();
  let pos = 0;
  for (let i = 0; i < bounds.entryCount; i += 1) {
    if (pos + CDFH_FIXED_LEN > cdBytes.byteLength) {
      return fallback('unreadable-directory', 'Truncated central directory entry');
    }
    if (view.getUint32(pos, true) !== CDFH_SIG) {
      return fallback('unreadable-directory', 'Invalid central directory signature');
    }
    const flags = view.getUint16(pos + 8, true);
    const method = view.getUint16(pos + 10, true);
    if (
      (flags & (FLAG_ENCRYPTED | FLAG_STRONG_ENCRYPTED)) !== 0 ||
      method === METHOD_AES
    ) {
      return fallback('encrypted', 'Encrypted ZIP entries cannot be appended');
    }
    const compSize32 = view.getUint32(pos + 20, true);
    const uncompSize32 = view.getUint32(pos + 24, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const diskStart16 = view.getUint16(pos + 34, true);
    const localOffset32 = view.getUint32(pos + 42, true);
    const nextPos = pos + CDFH_FIXED_LEN + nameLen + extraLen + commentLen;
    if (nextPos > cdBytes.byteLength) {
      return fallback('unreadable-directory', 'Central directory entry overflows');
    }

    const nameBytes = cdBytes.subarray(
      pos + CDFH_FIXED_LEN,
      pos + CDFH_FIXED_LEN + nameLen
    );
    const path = normalizePath(utf8Decoder.decode(nameBytes));

    let uncompressedSize = uncompSize32;
    let diskStart = diskStart16;
    const needsUncomp = uncompSize32 === U32_MAX;
    const needsComp = compSize32 === U32_MAX;
    const needsOff = localOffset32 === U32_MAX;
    const needsDisk = diskStart16 === U16_MAX;
    if (needsUncomp || needsComp || needsOff || needsDisk) {
      const extra = cdBytes.subarray(
        pos + CDFH_FIXED_LEN + nameLen,
        pos + CDFH_FIXED_LEN + nameLen + extraLen
      );
      const parsedExtra = readZip64ExtraUncompressedSize(
        extra,
        needsUncomp,
        needsComp,
        needsOff,
        needsDisk
      );
      if (!parsedExtra.ok) {
        return fallback(
          'zip64-mismatch',
          'Missing or truncated Zip64 extra field in central directory'
        );
      }
      if (parsedExtra.uncompressedSize !== undefined) {
        uncompressedSize = parsedExtra.uncompressedSize;
      }
      if (parsedExtra.diskStart !== undefined) {
        diskStart = parsedExtra.diskStart;
      }
    }
    if (diskStart !== 0) {
      return fallback('split-archive', 'Central directory entry spans another disk');
    }

    // Directory entries end with '/'; only file entries are tracked for size checks.
    if (!path.endsWith('/')) {
      const prev = entries.get(path);
      if (prev === undefined) entries.set(path, uncompressedSize);
      else if (prev !== uncompressedSize) entries.set(path, null);
    }
    pos = nextPos;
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
    cdOffset: bounds.cdOffset,
    cdSize: bounds.cdSize,
    cdBytes,
    entryCount: bounds.entryCount,
    entries,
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
  const header = new Uint8Array(LFH_FIXED_LEN + nameBytes.byteLength + extraLen);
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
  const extraPayloadLen = (needSize64 ? 16 : 0) + (needOff64 ? 8 : 0);
  const extraLen = extraPayloadLen > 0 ? 4 + extraPayloadLen : 0;
  const header = new Uint8Array(
    CDFH_FIXED_LEN + nameBytes.byteLength + extraLen
  );
  const view = new DataView(header.buffer);
  const version = extraLen > 0 ? 45 : 20;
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
  view.setUint16(30, extraLen, true);
  view.setUint16(32, 0, true);
  view.setUint16(34, 0, true);
  view.setUint16(36, 0, true);
  view.setUint32(38, 0, true);
  view.setUint32(42, needOff64 ? U32_MAX : localOffset, true);
  header.set(nameBytes, CDFH_FIXED_LEN);
  if (extraLen > 0) {
    let cur = CDFH_FIXED_LEN + nameBytes.byteLength;
    view.setUint16(cur, ZIP64_EXTRA_ID, true);
    view.setUint16(cur + 2, extraPayloadLen, true);
    cur += 4;
    if (needSize64) {
      view.setBigUint64(cur, BigInt(size), true);
      view.setBigUint64(cur + 8, BigInt(size), true);
      cur += 16;
    }
    if (needOff64) {
      view.setBigUint64(cur, BigInt(localOffset), true);
    }
  }
  return header;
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
  let pos = 0;
  if (needsZip64) {
    const zip64EocdOffset = cdOffset + cdSize;
    view.setUint32(pos, ZIP64_EOCD_SIG, true);
    view.setBigUint64(pos + 4, BigInt(44), true);
    view.setUint16(pos + 12, 45, true);
    view.setUint16(pos + 14, 45, true);
    view.setUint32(pos + 16, 0, true);
    view.setUint32(pos + 20, 0, true);
    view.setBigUint64(pos + 24, BigInt(totalEntries), true);
    view.setBigUint64(pos + 32, BigInt(totalEntries), true);
    view.setBigUint64(pos + 40, BigInt(cdSize), true);
    view.setBigUint64(pos + 48, BigInt(cdOffset), true);
    pos += ZIP64_EOCD_LEN;

    view.setUint32(pos, ZIP64_LOCATOR_SIG, true);
    view.setUint32(pos + 4, 0, true);
    view.setBigUint64(pos + 8, BigInt(zip64EocdOffset), true);
    view.setUint32(pos + 16, 1, true);
    pos += ZIP64_LOCATOR_LEN;
  }
  view.setUint32(pos, EOCD_SIG, true);
  view.setUint16(pos + 4, 0, true);
  view.setUint16(pos + 6, 0, true);
  view.setUint16(
    pos + 8,
    needsZip64 || totalEntries >= U16_MAX ? U16_MAX : totalEntries,
    true
  );
  view.setUint16(
    pos + 10,
    needsZip64 || totalEntries >= U16_MAX ? U16_MAX : totalEntries,
    true
  );
  view.setUint32(
    pos + 12,
    needsZip64 || cdSize >= U32_MAX ? U32_MAX : cdSize,
    true
  );
  view.setUint32(
    pos + 16,
    needsZip64 || cdOffset >= U32_MAX ? U32_MAX : cdOffset,
    true
  );
  view.setUint16(pos + 20, 0, true);
  return out;
}

/**
 * Append `newEntries` in place to `fileHandle` starting at `dir.cdOffset`,
 * copying old central directory records byte for byte and writing updated end
 * records.
 *
 * Returns `{ kind: 'fallback', reason: 'unsupported-writable', message }` if
 * the browser refuses `createWritable({ keepExistingData: true })` or `seek()`.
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
    return {
      kind: 'appended',
      bytes: dir.fileSize,
      fileCount: dir.entryCount,
      appended: 0,
    };
  }
  assertSafeZipEntryPaths(newEntries.map((e) => e.path));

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
  try {
    await writable.seek(dir.cdOffset);
  } catch (err) {
    await writable.abort().catch(() => {});
    return fallback(
      'unsupported-writable',
      `seek(${dir.cdOffset}) failed: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  try {
    const dos = dosDateTime();
    let currentOffset = dir.cdOffset;
    let bytesDone = 0;
    const newCdChunks: Uint8Array<ArrayBuffer>[] = [];
    const forceZip64 = options.forceZip64 === true;

    for (let i = 0; i < newEntries.length; i += 1) {
      const entry = newEntries[i]!;
      const blob = await entry.read();
      const data = new Uint8Array(await blob.arrayBuffer());
      const nameBytes = utf8Encoder.encode(entry.path);
      const entryCrc = crc32(data);
      const useLocalZip64 = forceZip64 || data.byteLength >= U32_MAX;
      const lfh = buildLocalHeader(
        nameBytes,
        data.byteLength,
        entryCrc,
        dos,
        useLocalZip64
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
      newCdChunks.push(cdfh);
      bytesDone += data.byteLength;
      options.onProgress?.({
        filesDone: i + 1,
        filesTotal: newEntries.length,
        bytesDone,
      });
    }

    const newCdOffset = currentOffset;
    let newCdSize = dir.cdBytes.byteLength;
    if (dir.cdBytes.byteLength > 0) {
      await writable.write(dir.cdBytes);
    }
    for (const chunk of newCdChunks) {
      await writable.write(chunk);
      newCdSize += chunk.byteLength;
    }

    const totalEntries = dir.entryCount + newEntries.length;
    const endRecords = buildEndRecords(
      totalEntries,
      newCdSize,
      newCdOffset,
      dir.isZip64 || forceZip64
    );
    await writable.write(endRecords);

    const totalBytes = newCdOffset + newCdSize + endRecords.byteLength;
    if (totalBytes < dir.fileSize && typeof writable.truncate === 'function') {
      await writable.truncate(totalBytes);
    }
    await writable.close();
    return {
      kind: 'appended',
      bytes: totalBytes,
      fileCount: totalEntries,
      appended: newEntries.length,
    };
  } catch (err) {
    await writable.abort().catch(() => {});
    throw err instanceof Error ? err : new Error(String(err));
  }
}
