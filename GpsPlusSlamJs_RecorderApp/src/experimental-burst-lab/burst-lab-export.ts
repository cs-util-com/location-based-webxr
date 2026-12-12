/**
 * EXPERIMENTAL burst photo lab: lossless PNG encoder and ZIP export builder.
 * Packages every kept frame (the whole WebXR camera image or its centre
 * square), `single.png`, `merged.png` and `burst.json`
 * via the framework's `packFilesAsZip` so a tester can share or download a
 * burst from the phone and inspect it offline.
 *
 * Sidecar: `burst-lab-export.ts.md`.
 */

import type { RgbaPixels } from 'gps-plus-slam-app-framework/ar/experimental-burst-photo/burst-image';
import type { BurstTransform } from 'gps-plus-slam-app-framework/ar/experimental-burst-photo/burst-transform';
import type { CameraIntrinsics } from 'gps-plus-slam-app-framework/ar/qr/qr-pose';
import { formatTimestamp } from 'gps-plus-slam-app-framework/storage/file-system-utils';
import {
  packFilesAsZip,
  type ZipEntrySource,
} from 'gps-plus-slam-app-framework/storage/pack-files-as-zip';
import {
  getBuildInfo,
  type BuildInfo,
} from 'gps-plus-slam-app-framework/utils/build-info';
import { crc32 } from 'gps-plus-slam-app-framework/utils/crc32';
import {
  assertSameFrameSize,
  type LabCropSize,
  type LabFrame,
  type LabMergeMethod,
  type LabMergeResult,
  type LabOneXMethod,
  type PlacementMethod,
} from './burst-lab-burst';

interface BurstExportSettings {
  readonly frames: number;
  /** `'whole'`: the whole WebXR camera image; a number: its centre square of that many px. */
  readonly cropSize: LabCropSize;
  readonly scale: number;
  readonly spacingMs: number;
  /** The method picked for 1x (2x always runs drizzle; `merge` at the top says what ran). */
  readonly merge: LabOneXMethod;
}

interface BurstExportFrameEntry {
  readonly index: number;
  readonly file: string;
  readonly timeMs: number;
  readonly readbackMs: number;
  readonly pose: {
    readonly position: readonly [number, number, number];
    readonly quaternion: readonly [number, number, number, number];
  };
  /** Intrinsics of this frame: of the uncropped image for a whole frame, moved with the square for a crop. */
  readonly intrinsics: CameraIntrinsics;
  /** Size of this frame's PNG in px. */
  readonly width: number;
  readonly height: number;
  readonly method: PlacementMethod | 'unselected';
  readonly shift: BurstTransform | null;
  /** Drizzle registration peak, or `null` (robust merge, or not selected). */
  readonly peak: number | null;
  /** Exposure gain the merge applied, or `null` when not selected. */
  readonly gain: number | null;
  /** Robust fitted brightness offset, or `null` (drizzle merge, or not selected). */
  readonly offset: number | null;
}

export interface BurstExportJson {
  readonly build: BuildInfo | null;
  readonly settings: BurstExportSettings;
  /** Size of every frame in px (one size per burst; it depends on the device and its orientation). */
  readonly frameSize: { readonly width: number; readonly height: number };
  readonly reference: number;
  /** The merge that ran. */
  readonly merge: LabMergeMethod;
  /** Time per merge stage in ms, in run order, ending with `total`. */
  readonly timingsMs: Readonly<Record<string, number>>;
  /** Noise and edge width against the single frame, and whether the unsharp mask ran (a number the merge could not measure is `null`); `gate` is always `merged` in the lab. */
  readonly quality: LabMergeResult['diagnostics']['quality'] & {
    readonly gate: 'merged' | 'skipped';
    readonly sharpened: boolean;
  };
  readonly skippedDuplicates: number;
  readonly summary: readonly string[];
  readonly frames: readonly BurstExportFrameEntry[];
}

export interface BurstExportInput {
  /** The kept frames, 8-bit RGBA, all one size. */
  readonly frames: readonly LabFrame[];
  readonly settings: BurstExportSettings;
  readonly result: LabMergeResult;
  /** Override build metadata (defaults to `getBuildInfo()` or `null` in dev/tests). */
  readonly build?: BuildInfo | null;
}

const PNG_SIGNATURE = Uint8Array.of(
  0x89,
  0x50,
  0x4e,
  0x47,
  0x0d,
  0x0a,
  0x1a,
  0x0a
);

function writeU32Be(buf: Uint8Array, offset: number, value: number): void {
  buf[offset] = (value >>> 24) & 0xff;
  buf[offset + 1] = (value >>> 16) & 0xff;
  buf[offset + 2] = (value >>> 8) & 0xff;
  buf[offset + 3] = value & 0xff;
}

/** Write a chunk's length and type at `at`; its data must follow at `at + 8`. Returns the data offset. */
function startChunk(
  out: Uint8Array,
  at: number,
  type: string,
  length: number
): number {
  writeU32Be(out, at, length);
  for (let i = 0; i < 4; i++) out[at + 4 + i] = type.charCodeAt(i);
  return at + 8;
}

/** Write the CRC of the chunk at `at` once its data is in place. */
function endChunk(out: Uint8Array, at: number, length: number): void {
  writeU32Be(
    out,
    at + 8 + length,
    crc32(out.subarray(at + 4, at + 8 + length))
  );
}

/** Largest stored DEFLATE block. */
const MAX_BLOCK = 65535;

/**
 * Encode top-left RGBA pixels as a lossless 8-bit RGB PNG (uncompressed
 * DEFLATE blocks: deterministic, synchronous, no DOM dependency). The
 * scanlines are written straight into the one output buffer, so a whole
 * frame of the WebXR camera image costs one PNG-sized allocation.
 */
export function encodeRgbaPng(rgba: RgbaPixels): Uint8Array {
  const { width, height, data } = rgba;
  const stride = 1 + width * 3;
  const rawLength = height * stride;
  const blockCount = Math.max(1, Math.ceil(rawLength / MAX_BLOCK));
  // zlib header, the stored blocks with a 5-byte header each, Adler-32.
  const zlibLength = 2 + rawLength + blockCount * 5 + 4;
  const ihdrAt = PNG_SIGNATURE.length;
  const idatAt = ihdrAt + 12 + 13;
  const iendAt = idatAt + 12 + zlibLength;
  const out = new Uint8Array(iendAt + 12);
  out.set(PNG_SIGNATURE, 0);

  const ihdr = startChunk(out, ihdrAt, 'IHDR', 13);
  writeU32Be(out, ihdr, width);
  writeU32Be(out, ihdr + 4, height);
  out[ihdr + 8] = 8; // 8-bit depth
  out[ihdr + 9] = 2; // RGB color type
  out[ihdr + 10] = 0; // deflate compression
  out[ihdr + 11] = 0; // adaptive filtering
  out[ihdr + 12] = 0; // no interlace
  endChunk(out, ihdrAt, 13);

  let dst = startChunk(out, idatAt, 'IDAT', zlibLength);
  // CMF=0x78 (DEFLATE, 32K window), FLG=0x01 (check bits: 0x7801 % 31 === 0).
  out[dst++] = 0x78;
  out[dst++] = 0x01;
  let s1 = 1;
  let s2 = 0;
  let written = 0;
  let leftInBlock = 0;
  const startBlock = () => {
    const len = Math.min(MAX_BLOCK, rawLength - written);
    out[dst++] = written + len === rawLength ? 0x01 : 0x00;
    out[dst++] = len & 0xff;
    out[dst++] = (len >>> 8) & 0xff;
    const nlen = ~len & 0xffff;
    out[dst++] = nlen & 0xff;
    out[dst++] = (nlen >>> 8) & 0xff;
    leftInBlock = len;
  };
  const put = (byte: number) => {
    if (leftInBlock === 0) startBlock();
    out[dst++] = byte;
    s1 = (s1 + byte) % 65521;
    s2 = (s2 + s1) % 65521;
    leftInBlock -= 1;
    written += 1;
  };
  if (rawLength === 0) startBlock();
  for (let y = 0; y < height; y++) {
    put(0); // Filter type 0 (None).
    const row = y * width * 4;
    for (let x = 0; x < width; x++) {
      const s = row + x * 4;
      put(data[s]!);
      put(data[s + 1]!);
      put(data[s + 2]!);
    }
  }
  writeU32Be(out, dst, ((s2 << 16) | s1) >>> 0);
  endChunk(out, idatAt, zlibLength);

  startChunk(out, iendAt, 'IEND', 0);
  endChunk(out, iendAt, 0);
  return out;
}

function readBuildInfo(): BuildInfo | null {
  try {
    return getBuildInfo();
  } catch {
    return null;
  }
}

function frameFilename(index: number): string {
  return `frames/frame-${String(index).padStart(2, '0')}.png`;
}

/** Suggested UTC filename for a saved burst zip. */
export function burstExportFilename(now: Date = new Date()): string {
  return `burst-lab-${formatTimestamp(now)}.zip`;
}

type PlacementFields = Pick<
  BurstExportFrameEntry,
  'method' | 'shift' | 'peak' | 'gain' | 'offset'
>;

/** A frame's placement as `burst.json` holds it; a frame without a record reads as unselected. */
function placementFields(
  rec: LabMergeResult['frames'][number] | undefined
): PlacementFields {
  if (!rec) {
    return {
      method: 'unselected',
      shift: null,
      peak: null,
      gain: null,
      offset: null,
    };
  }
  return {
    method: rec.method,
    shift: rec.transform,
    peak: rec.peak,
    gain: rec.gain,
    offset: rec.offset,
  };
}

/**
 * Pack the burst frames, `single.png`, `merged.png` and `burst.json` into a
 * store-mode ZIP blob via the framework's `packFilesAsZip`. Every PNG is a
 * lazy entry, encoded when the writer reaches it, so one PNG is held at a
 * time next to the ZIP being written. Carries only AR-local poses (no GPS
 * or location data). Rejects frames of different sizes with a
 * `RangeError`.
 */
export async function buildBurstExportZip(
  input: BurstExportInput
): Promise<Blob> {
  const { frames, settings, result } = input;
  assertSameFrameSize(frames);
  const build = input.build !== undefined ? input.build : readBuildInfo();
  const frameSize = {
    width: frames[0]?.rgba.width ?? 0,
    height: frames[0]?.rgba.height ?? 0,
  };

  const frameEntries: BurstExportFrameEntry[] = frames.map((frame, index) => {
    const rec = result.frames[index];
    return {
      index,
      file: frameFilename(index),
      timeMs: frame.timeMs,
      readbackMs: frame.readbackMs,
      pose: {
        position: frame.pose.position,
        quaternion: frame.pose.rotation,
      },
      intrinsics: frame.intrinsics,
      width: frame.rgba.width,
      height: frame.rgba.height,
      ...placementFields(rec),
    };
  });

  const manifest: BurstExportJson = {
    build,
    settings,
    frameSize,
    reference: result.reference,
    merge: result.method,
    timingsMs: result.diagnostics.stagesMs,
    quality: {
      ...result.diagnostics.quality,
      gate: result.diagnostics.gate,
      sharpened: result.diagnostics.sharpened,
    },
    skippedDuplicates: result.diagnostics.timing.skippedDuplicates,
    summary: result.lines,
    frames: frameEntries,
  };

  const png = (path: string, rgba: RgbaPixels): ZipEntrySource => ({
    path,
    load: () => encodeRgbaPng(rgba),
  });
  const entries: ZipEntrySource[] = [
    { path: 'burst.json', data: JSON.stringify(manifest, null, 2) },
    png('single.png', result.single),
    png('merged.png', result.merged),
    ...frames.map((frame, index) => png(frameFilename(index), frame.rgba)),
  ];

  return packFilesAsZip(entries);
}
