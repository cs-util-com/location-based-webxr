/**
 * EXPERIMENTAL burst photo lab: lossless PNG encoder and ZIP export builder.
 * Packages every kept crop frame, `single.png`, `merged.png` and `burst.json`
 * via the framework's `packFilesAsZip` so a tester can share or download a
 * burst from the phone and inspect it offline.
 *
 * Sidecar: `burst-lab-export.ts.md`.
 */

import {
  floatImageToRgba,
  type RgbaPixels,
} from 'gps-plus-slam-app-framework/ar/experimental-burst-photo/burst-image';
import type { BurstTransform } from 'gps-plus-slam-app-framework/ar/experimental-burst-photo/burst-transform';
import type {
  CameraIntrinsics,
  Pose,
} from 'gps-plus-slam-app-framework/ar/qr/qr-pose';
import { formatTimestamp } from 'gps-plus-slam-app-framework/storage/file-system-utils';
import {
  packFilesAsZip,
  type ZipEntryInput,
} from 'gps-plus-slam-app-framework/storage/pack-files-as-zip';
import {
  getBuildInfo,
  type BuildInfo,
} from 'gps-plus-slam-app-framework/utils/build-info';
import { crc32 } from 'gps-plus-slam-app-framework/utils/crc32';
import type {
  LabFrame,
  LabMergeMethod,
  LabMergeResult,
  LabOneXMethod,
  PlacementMethod,
} from './burst-lab-burst';

interface BurstExportSettings {
  readonly frames: number;
  readonly cropSize: number;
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
  readonly intrinsics: CameraIntrinsics;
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
  readonly reference: number;
  /** The merge that ran. */
  readonly merge: LabMergeMethod;
  /** Time per merge stage in ms, in run order, ending with `total`. */
  readonly timingsMs: Readonly<Record<string, number>>;
  /** Noise and edge width against the single frame, the noise gate and the unsharp mask (a number the merge could not measure is `null`). */
  readonly quality: LabMergeResult['diagnostics']['quality'] & {
    readonly gate: 'merged' | 'skipped';
    readonly sharpened: boolean;
  };
  readonly skippedDuplicates: number;
  readonly summary: readonly string[];
  readonly frames: readonly BurstExportFrameEntry[];
}

/** One kept frame as the export holds it: 8-bit RGBA and its metadata. */
export interface BurstExportFrame {
  readonly rgba: RgbaPixels;
  readonly pose: Pose;
  readonly intrinsics: CameraIntrinsics;
  readonly timeMs: number;
  readonly readbackMs: number;
}

/** An 8-bit RGBA copy of a burst frame (a third of the float frame's bytes). */
export function exportFrameOf(frame: LabFrame): BurstExportFrame {
  return {
    rgba: floatImageToRgba(frame.image),
    pose: frame.pose,
    intrinsics: frame.intrinsics,
    timeMs: frame.timeMs,
    readbackMs: frame.readbackMs,
  };
}

export interface BurstExportInput {
  readonly frames: readonly BurstExportFrame[];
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

function adler32(bytes: Uint8Array): number {
  let s1 = 1;
  let s2 = 0;
  for (let i = 0; i < bytes.length; i++) {
    s1 = (s1 + bytes[i]!) % 65521;
    s2 = (s2 + s1) % 65521;
  }
  return ((s2 << 16) | s1) >>> 0;
}

function writeU32Be(buf: Uint8Array, offset: number, value: number): void {
  buf[offset] = (value >>> 24) & 0xff;
  buf[offset + 1] = (value >>> 16) & 0xff;
  buf[offset + 2] = (value >>> 8) & 0xff;
  buf[offset + 3] = value & 0xff;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  writeU32Be(out, 0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  writeU32Be(out, 8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** Wrap raw scanlines in a valid zlib stream using uncompressed DEFLATE blocks. */
function zlibStore(raw: Uint8Array): Uint8Array {
  const MAX_BLOCK = 65535;
  const blockCount = Math.max(1, Math.ceil(raw.length / MAX_BLOCK));
  const out = new Uint8Array(2 + raw.length + blockCount * 5 + 4);
  // CMF=0x78 (DEFLATE, 32K window), FLG=0x01 (check bits: 0x7801 % 31 === 0).
  out[0] = 0x78;
  out[1] = 0x01;
  let dst = 2;
  let src = 0;
  for (let b = 0; b < blockCount; b++) {
    const len = Math.min(MAX_BLOCK, raw.length - src);
    const isFinal = b === blockCount - 1;
    out[dst++] = isFinal ? 0x01 : 0x00;
    out[dst++] = len & 0xff;
    out[dst++] = (len >>> 8) & 0xff;
    const nlen = ~len & 0xffff;
    out[dst++] = nlen & 0xff;
    out[dst++] = (nlen >>> 8) & 0xff;
    out.set(raw.subarray(src, src + len), dst);
    dst += len;
    src += len;
  }
  writeU32Be(out, dst, adler32(raw));
  return out;
}

/**
 * Encode top-left RGBA pixels as a lossless 8-bit RGB PNG (uncompressed
 * DEFLATE blocks: deterministic, synchronous, no DOM dependency).
 */
export function encodeRgbaPng(rgba: RgbaPixels): Uint8Array {
  const { width, height, data } = rgba;
  const stride = 1 + width * 3;
  const raw = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const rowDst = y * stride;
    raw[rowDst] = 0; // Filter type 0 (None).
    const rowSrc = y * width * 4;
    for (let x = 0; x < width; x++) {
      const s = rowSrc + x * 4;
      const d = rowDst + 1 + x * 3;
      raw[d] = data[s]!;
      raw[d + 1] = data[s + 1]!;
      raw[d + 2] = data[s + 2]!;
    }
  }

  const ihdr = new Uint8Array(13);
  writeU32Be(ihdr, 0, width);
  writeU32Be(ihdr, 4, height);
  ihdr[8] = 8; // 8-bit depth
  ihdr[9] = 2; // RGB color type
  ihdr[10] = 0; // deflate compression
  ihdr[11] = 0; // adaptive filtering
  ihdr[12] = 0; // no interlace

  const cIhdr = pngChunk('IHDR', ihdr);
  const cIdat = pngChunk('IDAT', zlibStore(raw));
  const cIend = pngChunk('IEND', new Uint8Array(0));

  const out = new Uint8Array(
    PNG_SIGNATURE.length + cIhdr.length + cIdat.length + cIend.length
  );
  let pos = 0;
  for (const part of [PNG_SIGNATURE, cIhdr, cIdat, cIend]) {
    out.set(part, pos);
    pos += part.length;
  }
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
 * Pack the burst crops, `single.png`, `merged.png` and `burst.json` into a
 * store-mode ZIP blob via the framework's `packFilesAsZip`. Carries only
 * AR-local poses (no GPS or location data).
 */
export async function buildBurstExportZip(
  input: BurstExportInput
): Promise<Blob> {
  const { frames, settings, result } = input;
  const build = input.build !== undefined ? input.build : readBuildInfo();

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
      ...placementFields(rec),
    };
  });

  const manifest: BurstExportJson = {
    build,
    settings,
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

  const entries: ZipEntryInput[] = [
    { path: 'burst.json', data: JSON.stringify(manifest, null, 2) },
    { path: 'single.png', data: encodeRgbaPng(result.single) },
    { path: 'merged.png', data: encodeRgbaPng(result.merged) },
    ...frames.map((frame, index) => ({
      path: frameFilename(index),
      data: encodeRgbaPng(frame.rgba),
    })),
  ];

  return packFilesAsZip(entries);
}
