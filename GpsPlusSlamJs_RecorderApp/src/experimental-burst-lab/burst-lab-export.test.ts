import { describe, expect, it, vi } from 'vitest';
import { inflateSync } from 'node:zlib';
import {
  BlobReader,
  TextWriter,
  Uint8ArrayWriter,
  ZipReader,
  type Entry,
  type FileEntry,
} from '@zip.js/zip.js';
import { imageInfo } from 'gps-plus-slam-app-framework/utils/image-header';
import type { Pose } from 'gps-plus-slam-app-framework/ar/qr/qr-pose';
import type { RgbaPixels } from 'gps-plus-slam-app-framework/ar/experimental-burst-photo/burst-image';
import { frameOfGrab, runLabMerge, type LabFrame } from './burst-lab-burst';
import {
  buildBurstExportZip,
  burstExportFilename,
  encodeRgbaPng,
  type BurstExportJson,
} from './burst-lab-export';
import type * as PackFilesAsZip from 'gps-plus-slam-app-framework/storage/pack-files-as-zip';

/** The entries of every pack, as the export handed them over (a pass-through spy). */
const packed = vi.hoisted(() => [] as unknown[][]);
/** Wraps each lazy entry's load as the packer runs it (identity by default). */
const onLoad = vi.hoisted(() => ({
  wrap: (_path: string, load: () => unknown): unknown => load(),
}));
vi.mock(
  'gps-plus-slam-app-framework/storage/pack-files-as-zip',
  async (importOriginal) => {
    const actual = await importOriginal<typeof PackFilesAsZip>();
    return {
      ...actual,
      packFilesAsZip: (...args: Parameters<typeof actual.packFilesAsZip>) => {
        const [entries, ...rest] = args;
        packed.push([...entries]);
        const wrapped = entries.map((entry) =>
          'load' in entry && typeof entry.load === 'function'
            ? {
                ...entry,
                load: () =>
                  onLoad.wrap(entry.path, entry.load) as ReturnType<
                    typeof entry.load
                  >,
              }
            : entry
        );
        return actual.packFilesAsZip(wrapped, ...rest);
      },
    };
  }
);

const STILL: Pose = { position: [0.1, 0.2, 0.3], rotation: [0, 0, 0, 1] };

function syntheticFrame(
  index: number,
  size = 16,
  height = size,
  crop: number | 'whole' = size
): LabFrame {
  const data = new Uint8ClampedArray(size * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      data[i] = (x * 13 + index * 7) & 255;
      data[i + 1] = (y * 17 + index * 11) & 255;
      data[i + 2] = ((x + y) * 9 + index * 3) & 255;
      data[i + 3] = 255;
    }
  }
  return frameOfGrab(
    {
      rgba: { data, width: size, height },
      pose: STILL,
      intrinsics: { fx: 500, fy: 500, cx: size / 2, cy: height / 2 },
      timeMs: index * 100,
      readbackMs: 3.5,
    },
    crop
  );
}

/** Extract the concatenated IDAT payload from a PNG byte buffer. */
function extractIdat(png: Uint8Array): Uint8Array {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let offset = 8;
  const parts: Uint8Array[] = [];
  while (offset + 8 <= png.length) {
    const len = view.getUint32(offset);
    const type = String.fromCharCode(
      png[offset + 4]!,
      png[offset + 5]!,
      png[offset + 6]!,
      png[offset + 7]!
    );
    if (type === 'IDAT') {
      parts.push(png.subarray(offset + 8, offset + 8 + len));
    }
    offset += 12 + len;
  }
  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

describe('encodeRgbaPng', () => {
  // Why this test matters: exported crops and results must be valid lossless
  // PNGs so offline analysis tools can read exact pixel values without JPEG
  // compression artefacts.
  it('encodes exact RGB pixels into a valid PNG that inflates losslessly', () => {
    const width = 5;
    const height = 3;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      data.set([(i * 17) & 255, (i * 31) & 255, (i * 47) & 255, 255], i * 4);
    }
    const png = encodeRgbaPng({ data, width, height });
    expect(imageInfo(png)).toEqual({ type: 'png', width, height });

    const raw = inflateSync(extractIdat(png));
    const stride = 1 + width * 3;
    expect(raw.length).toBe(height * stride);
    for (let y = 0; y < height; y++) {
      expect(raw[y * stride]).toBe(0);
      for (let x = 0; x < width; x++) {
        const p = y * width + x;
        const r = y * stride + 1 + x * 3;
        expect([raw[r], raw[r + 1], raw[r + 2]]).toEqual([
          data[p * 4],
          data[p * 4 + 1],
          data[p * 4 + 2],
        ]);
      }
    }
  });

  // Why this test matters: a 256 px or 512 px crop exceeds the 65535-byte
  // DEFLATE stored-block limit; multi-block splitting must produce valid zlib.
  it('handles images larger than one 65535-byte DEFLATE block', () => {
    const width = 200;
    const height = 150;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < data.length; i += 4) {
      data[i] = (i >> 2) & 255;
      data[i + 1] = 120;
      data[i + 2] = 200;
      data[i + 3] = 255;
    }
    const png = encodeRgbaPng({ data, width, height });
    expect(imageInfo(png)).toEqual({ type: 'png', width, height });
    const raw = inflateSync(extractIdat(png));
    expect(raw.length).toBe(height * (1 + width * 3));
  });
});

describe('buildBurstExportZip', () => {
  // Why this test matters: offline tools read the exported zip by its
  // documented layout (burst.json, single.png, merged.png, frames/frame-NN.png);
  // round-tripping through zip.js pins every file name, image size, metadata
  // field and the absence of GPS location data.
  it('packs burst.json, single.png, merged.png and every kept frame PNG', async () => {
    const frames = [0, 1, 2, 3].map((i) => syntheticFrame(i, 16));
    const settings = {
      frames: 4,
      cropSize: 16,
      scale: 2,
      spacingMs: 100,
      merge: 'robust' as const,
    };
    const result = runLabMerge(frames, { scale: 2, skippedDuplicates: 3 });
    const build = {
      commitHash: 'abc1234',
      appVersion: '0.1.0',
      libraryVersion: '1.29.0',
      frameworkVersion: '1.32.0',
      buildTime: '2026-12-08T00:00:00.000Z',
    };

    const blob = await buildBurstExportZip({
      frames,
      settings,
      result,
      build,
    });

    const reader = new ZipReader(new BlobReader(blob));
    const entries = await reader.getEntries();
    const names = entries.map((e) => e.filename).sort();
    expect(names).toEqual([
      'burst.json',
      'frames/frame-00.png',
      'frames/frame-01.png',
      'frames/frame-02.png',
      'frames/frame-03.png',
      'merged.png',
      'single.png',
    ]);

    const byName = new Map<string, Entry>(entries.map((e) => [e.filename, e]));
    const fileEntry = (name: string): FileEntry => {
      const entry = byName.get(name);
      if (!entry || entry.directory) throw new Error(`missing file ${name}`);
      return entry;
    };
    const jsonText = await fileEntry('burst.json').getData(new TextWriter());
    const meta = JSON.parse(jsonText) as BurstExportJson;

    expect(meta.build).toEqual(build);
    expect(meta.settings).toEqual(settings);
    expect(meta.reference).toBe(result.reference);
    expect(meta.skippedDuplicates).toBe(3);
    expect(meta.summary).toEqual(result.lines);
    expect(meta.frames).toHaveLength(4);
    expect(meta.frames[0]).toMatchObject({
      index: 0,
      file: 'frames/frame-00.png',
      timeMs: 0,
      readbackMs: 3.5,
      pose: { position: [0.1, 0.2, 0.3], quaternion: [0, 0, 0, 1] },
      intrinsics: { fx: 500, fy: 500, cx: 8, cy: 8 },
      width: 16,
      height: 16,
    });
    expect(meta.frameSize).toEqual({ width: 16, height: 16 });
    expect(meta.frames[0]!.shift).not.toBeNull();
    meta.frames.forEach((entry, i) => {
      expect(entry.gain).toBe(result.frames[i]!.gain);
      expect(entry.peak).toBe(result.frames[i]!.peak);
      expect(entry.offset).toBe(result.frames[i]!.offset);
    });
    // The merge that ran, its time per stage and its quality report, so a
    // burst read offline says what produced merged.png and what it cost.
    expect(meta.merge).toBe('drizzle');
    expect(meta.timingsMs).toEqual(result.diagnostics.stagesMs);
    expect(Object.keys(meta.timingsMs)).toEqual([
      'select',
      'register',
      'drizzle',
      'report',
      'total',
    ]);
    expect(Object.keys(meta.quality).sort()).toEqual([
      'edgePairs',
      'edgePairsUnsharpened',
      'edgeWidthChange',
      'edgeWidthChangeUnsharpened',
      'edgeWidthMerged',
      'edgeWidthSingle',
      'edgesLost',
      'gate',
      'noiseMerged',
      'noiseReduction',
      'noiseSingle',
      'sharpened',
    ]);
    expect(typeof meta.frames[1]!.gain).toBe('number');
    // Privacy invariant: no GPS/location fields are ever written.
    expect(jsonText).not.toMatch(/latitude|longitude|gps/i);

    const singleBytes = await fileEntry('single.png').getData(
      new Uint8ArrayWriter()
    );
    const mergedBytes = await fileEntry('merged.png').getData(
      new Uint8ArrayWriter()
    );
    const frame0Bytes = await fileEntry('frames/frame-00.png').getData(
      new Uint8ArrayWriter()
    );
    expect(imageInfo(singleBytes)).toEqual({
      type: 'png',
      width: 32,
      height: 32,
    });
    expect(imageInfo(mergedBytes)).toEqual({
      type: 'png',
      width: 32,
      height: 32,
    });
    expect(imageInfo(frame0Bytes)).toEqual({
      type: 'png',
      width: 16,
      height: 16,
    });

    await reader.close();
  });

  // Why this test matters: the later multi-frame merge reads the whole
  // WebXR camera image, which is not square and whose size depends on the
  // device and its orientation. A whole-frame export must hold every frame
  // at its full size, record that size once for the burst and per frame,
  // and keep the intrinsics of the uncropped image.
  it('exports whole non-square frames at full size with uncropped intrinsics', async () => {
    const frames = [0, 1, 2].map((i) => syntheticFrame(i, 12, 20, 'whole'));
    const settings = {
      frames: 3,
      cropSize: 'whole' as const,
      scale: 1,
      spacingMs: 0,
      merge: 'denoise' as const,
    };
    const result = runLabMerge(frames, { scale: 1 });
    const blob = await buildBurstExportZip({
      frames,
      settings,
      result,
      build: null,
    });
    const reader = new ZipReader(new BlobReader(blob));
    const entries = await reader.getEntries();
    const byName = new Map<string, Entry>(entries.map((e) => [e.filename, e]));
    const bytesOf = async (name: string): Promise<Uint8Array> => {
      const entry = byName.get(name);
      if (!entry || entry.directory) throw new Error(`missing file ${name}`);
      return entry.getData(new Uint8ArrayWriter());
    };
    for (const name of [
      'frames/frame-00.png',
      'frames/frame-02.png',
      'single.png',
      'merged.png',
    ]) {
      expect(imageInfo(await bytesOf(name))).toEqual({
        type: 'png',
        width: 12,
        height: 20,
      });
    }
    const json = byName.get('burst.json');
    if (!json || json.directory) throw new Error('missing burst.json');
    const meta = JSON.parse(
      await json.getData(new TextWriter())
    ) as BurstExportJson;
    expect(meta.settings.cropSize).toBe('whole');
    expect(meta.frameSize).toEqual({ width: 12, height: 20 });
    expect(meta.frames[1]).toMatchObject({
      width: 12,
      height: 20,
      intrinsics: { fx: 500, fy: 500, cx: 6, cy: 10 },
    });
    await reader.close();
  });

  // Why this test matters: burst.json records one frame size for the
  // burst. Frames of two sizes (the phone turned mid-burst) cannot share
  // it, so the export refuses them with a message instead of writing a
  // size that is wrong for some frames.
  it('refuses frames that differ in size', async () => {
    const frames = [0, 1, 2].map((i) => syntheticFrame(i, 12, 20, 'whole'));
    const result = runLabMerge(frames, { scale: 1 });
    const turned = syntheticFrame(3, 20, 12, 'whole');
    await expect(
      buildBurstExportZip({
        frames: [...frames, turned],
        settings: {
          frames: 4,
          cropSize: 'whole',
          scale: 1,
          spacingMs: 0,
          merge: 'denoise',
        },
        result,
        build: null,
      })
    ).rejects.toThrow(/frames differ in size: 12 x 20 px and 20 x 12 px/);
  });

  // Why this test matters: 16 whole frames make about 92 MB of PNGs. Built
  // all at once next to the 8-bit burst and the ZIP being written, they
  // put Save over the phone's memory. Every PNG is encoded only when the
  // ZIP writer reaches its entry, so one PNG at a time is held.
  it('hands every PNG to the ZIP writer unencoded, to encode when written', async () => {
    const frames = [0, 1, 2].map((i) => syntheticFrame(i, 12, 20, 'whole'));
    const result = runLabMerge(frames, { scale: 1 });
    packed.length = 0;
    await buildBurstExportZip({
      frames,
      settings: {
        frames: 3,
        cropSize: 'whole',
        scale: 1,
        spacingMs: 0,
        merge: 'denoise',
      },
      result,
      build: null,
    });
    expect(packed).toHaveLength(1);
    const lazy = packed[0]!
      .filter((e) => typeof (e as { load?: unknown }).load === 'function')
      .map((e) => (e as { path: string }).path);
    expect(lazy).toEqual([
      'single.png',
      'merged.png',
      'frames/frame-00.png',
      'frames/frame-01.png',
      'frames/frame-02.png',
    ]);
  });

  // Why this test matters: a lazy entry alone proves nothing. A closure
  // that returns a PNG encoded up front, or a first load that encodes
  // every image at once, still holds every PNG together. So the pixels of
  // each frame, the single and the merged count their reads, and each
  // entry's load is watched: its own image goes from no reads to some,
  // and no other image is read during it.
  it("reads each image's pixels only during its own entry's load", async () => {
    const frames = [0, 1, 2].map((i) => syntheticFrame(i, 12, 20, 'whole'));
    const result = runLabMerge(frames, { scale: 1 });
    const reads = new Map<string, number>();
    const counted = (name: string, rgba: RgbaPixels): RgbaPixels => {
      const { data } = rgba;
      reads.set(name, 0);
      return Object.defineProperty({ ...rgba }, 'data', {
        get: () => {
          reads.set(name, reads.get(name)! + 1);
          return data;
        },
      });
    };
    const countedFrames = frames.map((frame, i) => ({
      ...frame,
      rgba: counted(`frame-${i}`, frame.rgba),
    }));
    const countedResult = {
      ...result,
      single: counted('single', result.single),
      merged: counted('merged', result.merged),
    };
    const imageOf: Record<string, string> = {
      'single.png': 'single',
      'merged.png': 'merged',
      'frames/frame-00.png': 'frame-0',
      'frames/frame-01.png': 'frame-1',
      'frames/frame-02.png': 'frame-2',
    };
    const loads: Array<{
      path: string;
      before: Record<string, number>;
      after: Record<string, number>;
    }> = [];
    onLoad.wrap = (path, load) => {
      const before = Object.fromEntries(reads);
      const data = load();
      loads.push({ path, before, after: Object.fromEntries(reads) });
      return data;
    };
    try {
      await buildBurstExportZip({
        frames: countedFrames,
        settings: {
          frames: 3,
          cropSize: 'whole',
          scale: 1,
          spacingMs: 0,
          merge: 'denoise',
        },
        result: countedResult,
        build: null,
      });
    } finally {
      onLoad.wrap = (_path, load) => load();
    }
    expect(loads.map((l) => l.path)).toEqual(Object.keys(imageOf));
    for (const { path, before, after } of loads) {
      const own = imageOf[path]!;
      expect(before[own], `${own} before its load`).toBe(0);
      expect(after[own], `${own} after its load`).toBeGreaterThan(0);
      for (const other of Object.values(imageOf)) {
        if (other === own) continue;
        expect(after[other], `${other} during the load of ${own}`).toBe(
          before[other]
        );
      }
    }
  });

  // Why this test matters: deterministic UTC filenames avoid collisions when
  // saving multiple bursts on a phone.
  it('formats a UTC zip filename', () => {
    expect(burstExportFilename(new Date('2026-12-08T07:15:09Z'))).toBe(
      'burst-lab-2026-12-08_07-15-09utc.zip'
    );
  });
});
