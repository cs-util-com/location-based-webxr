import { describe, expect, it } from 'vitest';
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
import { cropGrab, runLabMerge, type LabFrame } from './burst-lab-burst';
import {
  buildBurstExportZip,
  burstExportFilename,
  encodeRgbaPng,
  exportFrameOf,
  type BurstExportJson,
} from './burst-lab-export';

const STILL: Pose = { position: [0.1, 0.2, 0.3], rotation: [0, 0, 0, 1] };

function syntheticFrame(index: number, size = 16): LabFrame {
  const data = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      data[i] = (x * 13 + index * 7) & 255;
      data[i + 1] = (y * 17 + index * 11) & 255;
      data[i + 2] = ((x + y) * 9 + index * 3) & 255;
      data[i + 3] = 255;
    }
  }
  return cropGrab(
    {
      rgba: { data, width: size, height: size },
      pose: STILL,
      intrinsics: { fx: 500, fy: 500, cx: size / 2, cy: size / 2 },
      timeMs: index * 100,
      readbackMs: 3.5,
    },
    size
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
      frames: frames.map(exportFrameOf),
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
    });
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

  // Why this test matters: the page keeps the last burst for Save after
  // the merge. Float RGB frames take 12 bytes a pixel and sit outside the
  // merge's memory budget; the kept copy is 8-bit RGBA (4 bytes), carries
  // the metadata burst.json needs, and holds no reference to the float image.
  it('keeps an 8-bit copy of a frame for the export', () => {
    const frame = syntheticFrame(2, 16);
    const kept = exportFrameOf(frame);
    expect(kept.rgba.data).toBeInstanceOf(Uint8ClampedArray);
    expect(kept.rgba.data.length).toBe(16 * 16 * 4);
    expect([kept.rgba.width, kept.rgba.height]).toEqual([16, 16]);
    expect(Array.from(kept.rgba.data.subarray(0, 4))).toEqual([14, 22, 6, 255]);
    expect(kept).toEqual({
      rgba: kept.rgba,
      pose: frame.pose,
      intrinsics: frame.intrinsics,
      timeMs: frame.timeMs,
      readbackMs: frame.readbackMs,
    });
  });

  // Why this test matters: deterministic UTC filenames avoid collisions when
  // saving multiple bursts on a phone.
  it('formats a UTC zip filename', () => {
    expect(burstExportFilename(new Date('2026-12-08T07:15:09Z'))).toBe(
      'burst-lab-2026-12-08_07-15-09utc.zip'
    );
  });
});
