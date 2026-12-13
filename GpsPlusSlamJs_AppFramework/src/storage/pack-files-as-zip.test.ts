/**
 * Why this test matters: the packer is the ONE store-mode writer behind the
 * starter zip, the rebuild and the coverage embed. A range-reading consumer
 * slices entries out as raw bytes, so a single DEFLATE'd entry would read
 * back as garbage on a device. STORE mode is therefore verified against a
 * hand-rolled central-directory parser deliberately independent of
 * `@zip.js/zip.js` (a shared misreading of the format would cancel out), a
 * discipline kept from community PR #321's test. The error paths are the
 * PR review's confirmed gaps: an unsafe path anywhere, an `undefined`
 * payload (what `JSON.stringify` returns for an unserialisable value), and
 * a writer failure that must not surface as a raw library error.
 */

import {
  BlobReader,
  BlobWriter,
  TextReader,
  TextWriter,
  Uint8ArrayReader,
  Uint8ArrayWriter,
  ZipReader,
  ZipWriter,
  type FileEntry,
} from '@zip.js/zip.js';
import { describe, expect, it, vi } from 'vitest';

import { packFilesAsZip, ZipPackagingError } from './pack-files-as-zip';
import { readStoredCentralDirectory } from '../test-utils/zip-central-directory';

async function readAllEntries(blob: Blob): Promise<FileEntry[]> {
  const reader = new ZipReader(new BlobReader(blob));
  try {
    return (await reader.getEntries()).filter(
      (e): e is FileEntry => !e.directory
    );
  } finally {
    await reader.close();
  }
}

describe('packFilesAsZip', () => {
  it('returns an application/zip blob containing every declared entry, text and binary', async () => {
    const bytes = new Uint8Array([1, 2, 3, 250]);
    const blob = await packFilesAsZip([
      { path: 'tour.json', data: JSON.stringify({ name: 'Harbour Walk' }) },
      { path: 'assets/a.png', data: new Blob([bytes]) },
      { path: 'assets/b.bin', data: bytes },
    ]);

    expect(blob.type).toBe('application/zip');
    const entries = await readAllEntries(blob);
    expect(entries.map((e) => e.filename).sort()).toEqual([
      'assets/a.png',
      'assets/b.bin',
      'tour.json',
    ]);
    const manifest = entries.find((e) => e.filename === 'tour.json');
    expect(JSON.parse(await manifest!.getData(new TextWriter()))).toEqual({
      name: 'Harbour Walk',
    });
    const b = entries.find((e) => e.filename === 'assets/b.bin');
    expect(await b!.getData(new Uint8ArrayWriter())).toEqual(bytes);
  });

  it('stores every entry uncompressed, in both the local header and the central directory', async () => {
    const blob = await packFilesAsZip([
      { path: 'tour.json', data: '{"x":1}' },
      { path: 'assets/a.png', data: new Blob(['aaaaaaaaaaaaaaaaaaaaaaaa']) },
    ]);
    const central = readStoredCentralDirectory(
      new Uint8Array(await blob.arrayBuffer())
    );
    expect(central.map((e) => e.name).sort()).toEqual([
      'assets/a.png',
      'tour.json',
    ]);
    for (const entry of central) {
      expect(entry.stored).toBe(true);
      expect(entry.compressedSize).toBe(entry.uncompressedSize);
    }
  });

  it('packs an empty entry list into a valid, empty archive (the starter zip case)', async () => {
    const blob = await packFilesAsZip([]);
    expect(blob.size).toBeGreaterThan(0);
    expect(await readAllEntries(blob)).toEqual([]);
  });

  it('rejects an unsafe or duplicate path BEFORE writing, as a ZipPackagingError', async () => {
    await expect(
      packFilesAsZip([{ path: '../evil.json', data: '{}' }])
    ).rejects.toBeInstanceOf(ZipPackagingError);
    await expect(
      packFilesAsZip([
        { path: 'assets/same.bin', data: 'a' },
        { path: 'assets/same.bin', data: 'b' },
      ])
    ).rejects.toThrow(/assets\/same\.bin/);
  });

  it('rejects an undefined payload BEFORE writing - what JSON.stringify returns for an unserialisable value', async () => {
    const data = JSON.stringify(undefined); // typed string, undefined at runtime
    await expect(packFilesAsZip([{ path: 'tour.json', data }])).rejects.toThrow(
      /tour\.json.*no writable data/
    );
  });

  it('wraps a failure of the underlying writer in a ZipPackagingError', async () => {
    // A data source whose stream throws mid-write: the packer must not leak
    // the raw library error, nor resolve with a partial archive.
    const broken = new Blob(['x']);
    Object.defineProperty(broken, 'stream', {
      value: () =>
        new ReadableStream({
          start(controller) {
            controller.error(new Error('disk gone'));
          },
        }),
    });
    await expect(
      packFilesAsZip([{ path: 'a.bin', data: broken }])
    ).rejects.toBeInstanceOf(ZipPackagingError);
  });
});

describe('packFilesAsZip lazy entries', () => {
  // Why this test matters: a caller with large payloads (the burst lab's
  // whole-frame PNGs, about 5 MB each) must not hold them all at once. A
  // lazy entry is loaded only when the writer reaches it, so loads
  // interleave with writes; loading every entry first would hold them all.
  it('loads each lazy entry when the writer reaches it, and writes what it loaded', async () => {
    const events: string[] = [];
    const realAdd = ZipWriter.prototype.add;
    const addSpy = vi
      .spyOn(ZipWriter.prototype, 'add')
      .mockImplementation(function (this: ZipWriter<unknown>, ...args) {
        events.push(`add ${args[0]}`);
        return realAdd.apply(this, args);
      });
    const lazy = (path: string, text: string) => ({
      path,
      load: () => {
        events.push(`load ${path}`);
        return text;
      },
    });
    try {
      const blob = await packFilesAsZip([
        { path: 'eager.txt', data: 'e' },
        lazy('a.txt', 'aa'),
        lazy('b.txt', 'bbb'),
      ]);
      expect(events).toEqual([
        'add eager.txt',
        'load a.txt',
        'add a.txt',
        'load b.txt',
        'add b.txt',
      ]);
      const entries = await readAllEntries(blob);
      const text = async (name: string) =>
        entries.find((e) => e.filename === name)!.getData(new TextWriter());
      expect(await text('a.txt')).toBe('aa');
      expect(await text('b.txt')).toBe('bbb');
    } finally {
      addSpy.mockRestore();
    }
  });

  // Why this test matters: a lazy entry's payload cannot be checked before
  // writing starts, so it is checked as it loads. A bad payload or a
  // failing load must still surface as a ZipPackagingError naming the
  // entry, never as a raw library error or a partial archive; an unsafe
  // lazy path is still refused before anything is loaded. A failing load
  // names its path and keeps the original as `cause`: with dozens of
  // whole-frame entries, "writing the archive failed" alone says nothing
  // about which frame could not be made.
  it('refuses a bad lazy payload or a failing load as a ZipPackagingError', async () => {
    await expect(
      packFilesAsZip([
        { path: 'a.json', load: () => undefined as unknown as string },
      ])
    ).rejects.toThrow(/a\.json.*no writable data/);
    const outOfMemory = new Error('out of memory');
    const failed = await packFilesAsZip([
      { path: 'ok.txt', data: 'x' },
      {
        path: 'frames/b.png',
        load: () => {
          throw outOfMemory;
        },
      },
    ]).catch((err: unknown) => err);
    expect(failed).toBeInstanceOf(ZipPackagingError);
    expect((failed as Error).message).toMatch(/frames\/b\.png.*out of memory/);
    expect((failed as Error).cause).toBe(outOfMemory);
    const load = vi.fn(() => 'x');
    await expect(
      packFilesAsZip([{ path: '../escape.txt', load }])
    ).rejects.toBeInstanceOf(ZipPackagingError);
    expect(load).not.toHaveBeenCalled();
  });
});

describe('packFilesAsZip large archives', () => {
  // Why this test matters: the archive is gathered into Blob segments as
  // it is written, so a large archive is not held twice in memory while it
  // closes. Entries that span several segments must still read back byte
  // for byte, and the Blob must keep its zip type.
  it('reads back entries that span several segments byte for byte', async () => {
    const big = (seed: number) => {
      const bytes = new Uint8Array(3_500_000);
      for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31 + seed) & 255;
      return bytes;
    };
    const payloads = [big(1), big(2), big(3)];
    const blob = await packFilesAsZip(
      payloads.map((data, i) => ({ path: `f${i}.bin`, load: () => data }))
    );
    expect(blob.type).toBe('application/zip');
    const entries = await readAllEntries(blob);
    for (const [i, data] of payloads.entries()) {
      const entry = entries.find((e) => e.filename === `f${i}.bin`)!;
      const read = await entry.getData(new Uint8ArrayWriter());
      expect(read.length).toBe(data.length);
      expect(Buffer.compare(read, data)).toBe(0);
    }
    // The independent central-directory reader: zip.js reading zip.js's
    // own output would hide an offset the segments shifted.
    const central = readStoredCentralDirectory(
      new Uint8Array(await blob.arrayBuffer())
    );
    expect(central.map((e) => e.name)).toEqual(['f0.bin', 'f1.bin', 'f2.bin']);
    for (const entry of central) {
      expect(entry.stored).toBe(true);
      expect(entry.compressedSize).toBe(3_500_000);
      expect(entry.uncompressedSize).toBe(3_500_000);
    }
  });

  // Why this test matters: segmenting is a memory measure and must not
  // change a byte. A timeless archive is compared with what zip.js's own
  // BlobWriter, which holds the archive in one piece, writes from the same
  // entries and options; a segment boundary that dropped, doubled or
  // reordered a chunk would show here even where a reader recovers.
  it("writes a timeless archive byte for byte as zip.js's BlobWriter does", async () => {
    const big = new Uint8Array(9_000_000);
    for (let i = 0; i < big.length; i++) big[i] = (i * 7) & 255;
    const entries = [
      { path: 'a.txt', data: 'hello' },
      { path: 'big.bin', data: big },
      { path: 'c.bin', data: new Uint8Array([1, 2, 3]) },
    ];
    const reference = new ZipWriter(new BlobWriter('application/zip'), {
      level: 0,
      lastModDate: new Date(1980, 0, 1),
      extendedTimestamp: false,
    });
    await reference.add('a.txt', new TextReader('hello'));
    await reference.add('big.bin', new Uint8ArrayReader(big));
    await reference.add(
      'c.bin',
      new Uint8ArrayReader(new Uint8Array([1, 2, 3]))
    );
    const expected = new Uint8Array(
      await (await reference.close()).arrayBuffer()
    );
    const packed = await packFilesAsZip(entries, { timeless: true });
    const actual = new Uint8Array(await packed.arrayBuffer());
    expect(actual.length).toBe(expected.length);
    expect(Buffer.compare(actual, expected)).toBe(0);
  });
});

describe('packFilesAsZip timeless', () => {
  // Why this test matters: an archive that must not carry the time it was
  // made (a measurement upload says "no time anywhere") has to come out
  // byte-identical whenever it is packed; the default keeps the clock.
  it('packs the same entries to the same bytes at any clock time', async () => {
    const entries = [
      { path: 'a/b.txt', data: 'hello' },
      { path: 'c.bin', data: new Uint8Array([1, 2, 3]) },
    ];
    const bytesAt = async (
      iso: string,
      options?: { timeless: boolean }
    ): Promise<Uint8Array> => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(iso));
      try {
        const blob = await packFilesAsZip(entries, options);
        return new Uint8Array(await blob.arrayBuffer());
      } finally {
        vi.useRealTimers();
      }
    };
    const timeless = { timeless: true };
    expect(await bytesAt('2031-05-06T07:08:09Z', timeless)).toEqual(
      await bytesAt('2042-11-12T13:14:15Z', timeless)
    );
    expect(await bytesAt('2031-05-06T07:08:09Z')).not.toEqual(
      await bytesAt('2042-11-12T13:14:15Z')
    );
  });
});
