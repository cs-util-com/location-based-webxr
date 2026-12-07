/**
 * Unit tests for in-place ZIP appending (`zip-append.ts`).
 *
 * Covers every fallback reason (unreadable directory, encrypted entry, split
 * archive, Zip64/EOCD mismatch, unsupported keepExistingData/seek) and an
 * abort mid-write leaving the original file byte-identical.
 */

import { describe, expect, it, vi } from 'vitest';
import {
  BlobReader,
  BlobWriter,
  TextReader,
  Uint8ArrayWriter,
  ZipReader,
  ZipWriter,
} from '@zip.js/zip.js';
import {
  MockOPFSDirectoryHandle,
  MockOPFSFileHandle,
} from '../test-utils/browser-mocks';
import {
  appendEntriesToZipFile,
  inspectZipDirectory,
  verifyZipFileSnapshot,
  type ZipAppendEntry,
} from './zip-append';
import { ZIP_APPEND_DIRECTORY_LIMITS } from './archive-limits';

async function makeZip(
  entries: Record<string, string | Uint8Array>,
  options: { level?: number; zip64?: boolean } = {}
): Promise<Uint8Array<ArrayBuffer>> {
  const writer = new ZipWriter(new BlobWriter('application/zip'), {
    level: options.level ?? 0,
    zip64: options.zip64 ?? false,
  });
  for (const [path, data] of Object.entries(entries)) {
    if (typeof data === 'string') {
      await writer.add(path, new TextReader(data), {
        zip64: options.zip64 ?? false,
      });
    } else {
      await writer.add(path, new Blob([new Uint8Array(data)]).stream(), {
        zip64: options.zip64 ?? false,
      });
    }
  }
  const blob = await writer.close();
  return new Uint8Array(await blob.arrayBuffer());
}

async function readAllEntries(blob: Blob): Promise<Map<string, Uint8Array>> {
  const reader = new ZipReader(new BlobReader(blob));
  const out = new Map<string, Uint8Array>();
  for (const entry of await reader.getEntries()) {
    if (!entry.directory) {
      out.set(entry.filename, await entry.getData(new Uint8ArrayWriter()));
    }
  }
  await reader.close();
  return out;
}

function appendEntry(path: string, content: string): ZipAppendEntry {
  const bytes = new TextEncoder().encode(content);
  return {
    path,
    size: bytes.byteLength,
    read: () => Promise.resolve(new Blob([bytes])),
  };
}

describe('zip-append', () => {
  // Why this test matters: appending missing entries must preserve old local
  // headers and compressed bytes byte-for-byte while making every old and new
  // entry readable by zip.js.
  it('appends new entries in place while keeping old bytes before the central directory identical', async () => {
    const oldBytes = await makeZip(
      {
        'session.json': '{"v":1}',
        'actions/000001.json': '{"type":"start"}',
        'images/frame-000001.jpg': 'compressed-or-stored-image-1',
      },
      { level: 6 }
    );
    const dir = await inspectZipDirectory(new Blob([oldBytes]));
    expect(dir.kind).toBe('ok');
    if (dir.kind !== 'ok') return;

    const folder = new MockOPFSDirectoryHandle('downloads');
    folder.setStoredContent('rec.zip', oldBytes.slice().buffer);
    const handle = new MockOPFSFileHandle('rec.zip', folder, 'rec.zip');

    const result = await appendEntriesToZipFile(handle, dir, [
      appendEntry('actions/000002.json', '{"type":"end"}'),
      appendEntry('images/frame-000002.jpg', 'image-2-bytes'),
    ]);

    expect(result.kind).toBe('appended');
    if (result.kind !== 'appended') return;
    expect(result.appended).toBe(2);
    expect(result.fileCount).toBe(5);

    const updatedFile = await handle.getFile();
    expect(updatedFile.size).toBe(result.bytes);
    const updatedBytes = new Uint8Array(await updatedFile.arrayBuffer());
    // Every byte before the old central directory (all old local headers + data)
    // must be byte-identical.
    expect(updatedBytes.slice(0, dir.cdOffset)).toEqual(
      oldBytes.slice(0, dir.cdOffset)
    );

    const entries = await readAllEntries(updatedFile);
    expect([...entries.keys()].sort()).toEqual([
      'actions/000001.json',
      'actions/000002.json',
      'images/frame-000001.jpg',
      'images/frame-000002.jpg',
      'session.json',
    ]);
    expect(new TextDecoder().decode(entries.get('actions/000002.json'))).toBe(
      '{"type":"end"}'
    );
    expect(
      new TextDecoder().decode(entries.get('images/frame-000001.jpg'))
    ).toBe('compressed-or-stored-image-1');
  });

  // Why this test matters: each unusual or damaged directory format must
  // trigger a clean fallback reason instead of writing a corrupt archive.
  it('falls back on unreadable, encrypted, split, and Zip64-mismatched directories', async () => {
    // 1. Unreadable (not a zip)
    const unreadable = await inspectZipDirectory(new Blob(['not a zip file']));
    expect(unreadable).toMatchObject({
      kind: 'fallback',
      reason: 'unreadable-directory',
    });

    // 2. Encrypted entry (general purpose bit 0 set in CDFH)
    const encBytes = (await makeZip({ 'a.txt': 'hello' })).slice();
    const cdStart = encBytes.findIndex(
      (_, i) =>
        encBytes[i] === 0x50 &&
        encBytes[i + 1] === 0x4b &&
        encBytes[i + 2] === 0x01 &&
        encBytes[i + 3] === 0x02
    );
    expect(cdStart).toBeGreaterThan(0);
    encBytes[cdStart + 8] = (encBytes[cdStart + 8] ?? 0) | 0x01;
    expect(await inspectZipDirectory(new Blob([encBytes]))).toMatchObject({
      kind: 'fallback',
      reason: 'encrypted',
    });

    // 3. Split archive (non-zero disk number in EOCD)
    const splitBytes = (await makeZip({ 'a.txt': 'hello' })).slice();
    const eocdStart = splitBytes.length - 22;
    splitBytes[eocdStart + 4] = 1;
    expect(await inspectZipDirectory(new Blob([splitBytes]))).toMatchObject({
      kind: 'fallback',
      reason: 'split-archive',
    });

    // 4. Zip64 mismatch (EOCD sentinel 0xffffffff without a Zip64 locator)
    const z64Mismatch = (await makeZip({ 'a.txt': 'hello' })).slice();
    const view = new DataView(z64Mismatch.buffer);
    view.setUint32(z64Mismatch.length - 22 + 12, 0xffffffff, true);
    expect(await inspectZipDirectory(new Blob([z64Mismatch]))).toMatchObject({
      kind: 'fallback',
      reason: 'zip64-mismatch',
    });
  });

  // Why this test matters: Chrome for Android may refuse keepExistingData or
  // seek on a picked file; the helper must fall back cleanly without throwing
  // or touching the file.
  it('falls back when createWritable({ keepExistingData: true }) or seek is unsupported or refused', async () => {
    const oldBytes = await makeZip({ 'a.txt': 'hello' });
    const dir = await inspectZipDirectory(new Blob([oldBytes]));
    if (dir.kind !== 'ok') throw new Error('expected ok');

    const refusedCreate = {
      name: 'rec.zip',
      createWritable: vi.fn(() =>
        Promise.reject(new DOMException('not supported', 'NotSupportedError'))
      ),
    } as unknown as FileSystemFileHandle;
    expect(
      await appendEntriesToZipFile(refusedCreate, dir, [
        appendEntry('b.txt', 'world'),
      ])
    ).toMatchObject({ kind: 'fallback', reason: 'unsupported-writable' });

    const abort = vi.fn(() => Promise.resolve());
    const seek = vi.fn(() => Promise.reject(new Error('seek refused')));
    const refusedSeek = {
      name: 'rec.zip',
      getFile: vi.fn(() => Promise.resolve(new File([oldBytes], 'rec.zip'))),
      createWritable: vi.fn(() =>
        Promise.resolve({
          seek,
          truncate: vi.fn(() => Promise.resolve()),
          write: vi.fn(),
          close: vi.fn(),
          abort,
        })
      ),
    } as unknown as FileSystemFileHandle;
    const seekResult = await appendEntriesToZipFile(refusedSeek, dir, [
      appendEntry('b.txt', 'world'),
    ]);
    expect(seekResult).toMatchObject({
      kind: 'fallback',
      reason: 'unsupported-writable',
      message: expect.stringContaining('seek refused'),
    });
    expect(seek).toHaveBeenCalledWith(dir.cdOffset);
    expect(abort).toHaveBeenCalledTimes(1);
  });

  // Why this test matters: a write failure mid-append (e.g. disk full) must
  // abort the writable so the browser discards its swap copy and leaves the
  // original zip unchanged.
  it('aborts the writable and leaves the original file unchanged when a write fails mid-append', async () => {
    const oldBytes = await makeZip({ 'a.txt': 'original' });
    const dir = await inspectZipDirectory(new Blob([oldBytes]));
    if (dir.kind !== 'ok') throw new Error('expected ok');

    const folder = new MockOPFSDirectoryHandle('downloads');
    folder.setStoredContent('rec.zip', oldBytes.slice().buffer);
    const handle = new MockOPFSFileHandle('rec.zip', folder, 'rec.zip');
    const origCreate = handle.createWritable.bind(handle);
    let aborted = false;
    vi.spyOn(handle, 'createWritable').mockImplementation(async (opts) => {
      const w = await origCreate(opts);
      let writes = 0;
      const origWrite = w.write;
      w.write = vi.fn(async (data: FileSystemWriteChunkType) => {
        writes += 1;
        if (writes === 2) throw new Error('No space left on device');
        return origWrite(data);
      });
      const origAbort = w.abort;
      w.abort = vi.fn(async () => {
        aborted = true;
        return origAbort();
      });
      return w;
    });

    await expect(
      appendEntriesToZipFile(handle, dir, [appendEntry('b.txt', 'new-data')])
    ).rejects.toThrow('No space left on device');
    expect(aborted).toBe(true);

    const after = new Uint8Array(await (await handle.getFile()).arrayBuffer());
    expect(after).toEqual(oldBytes);
  });
  // Why this test matters: desktop zip tools write explicit directory records
  // ("actions/"); the reported file count must count files only, because the
  // caller compares it with a read-back that skips directories, and a mismatch
  // would leave a correct write unconfirmed forever.
  it('counts only file entries in fileCount when the old zip has directory records', async () => {
    const writer = new ZipWriter(new BlobWriter('application/zip'), {
      level: 0,
    });
    await writer.add('actions/', undefined, { directory: true });
    await writer.add('actions/000001.json', new TextReader('{"type":"a"}'));
    await writer.add('images/', undefined, { directory: true });
    await writer.add('images/frame-000001.jpg', new TextReader('img-1'));
    const oldBytes = new Uint8Array(await (await writer.close()).arrayBuffer());
    const dir = await inspectZipDirectory(new Blob([oldBytes]));
    if (dir.kind !== 'ok') throw new Error('expected ok');

    const folder = new MockOPFSDirectoryHandle('downloads');
    folder.setStoredContent('rec.zip', oldBytes.slice().buffer);
    const handle = new MockOPFSFileHandle('rec.zip', folder, 'rec.zip');
    const result = await appendEntriesToZipFile(handle, dir, [
      appendEntry('actions/000002.json', '{"type":"b"}'),
    ]);

    expect(result).toMatchObject({ kind: 'appended', fileCount: 3 });
    const files = await readAllEntries(await handle.getFile());
    expect(files.size).toBe(3);
  });

  // Why this test matters: when the new archive is shorter than the old file
  // (a long old archive comment), the tail must be cut off, or a reader finds
  // the old end record first and loses the appended entries. A writable that
  // cannot truncate must fall back before anything is written.
  it('falls back without writing when the writable cannot truncate', async () => {
    const writer = new ZipWriter(new BlobWriter('application/zip'), {
      level: 0,
    });
    await writer.add('a.txt', new TextReader('hello'));
    const comment = new TextEncoder().encode('c'.repeat(2000));
    const oldBytes = new Uint8Array(
      await (await writer.close(comment)).arrayBuffer()
    );
    const dir = await inspectZipDirectory(new Blob([oldBytes]));
    if (dir.kind !== 'ok') throw new Error('expected ok');

    const folder = new MockOPFSDirectoryHandle('downloads');
    folder.setStoredContent('rec.zip', oldBytes.slice().buffer);
    const handle = new MockOPFSFileHandle('rec.zip', folder, 'rec.zip');
    const origCreate = handle.createWritable.bind(handle);
    vi.spyOn(handle, 'createWritable').mockImplementation(async (opts) => {
      const w = await origCreate(opts);
      Object.defineProperty(w, 'truncate', { value: undefined });
      return w;
    });

    const result = await appendEntriesToZipFile(handle, dir, [
      appendEntry('b.txt', 'world'),
    ]);

    expect(result).toMatchObject({
      kind: 'fallback',
      reason: 'unsupported-writable',
    });
    const after = new Uint8Array(await (await handle.getFile()).arrayBuffer());
    expect(after).toEqual(oldBytes);
  });

  // Why this test matters: the append overwrites everything from the old
  // central directory on; an entry whose local header sits at or past that
  // offset would be clobbered while its directory record is copied unchanged,
  // and a directory-only read-back cannot see it.
  it('falls back when a local header offset reaches the central directory', async () => {
    const bytes = (
      await makeZip({ 'a.txt': 'hello', 'b.txt': 'world' })
    ).slice();
    const dir = await inspectZipDirectory(new Blob([bytes]));
    if (dir.kind !== 'ok') throw new Error('expected ok');
    const view = new DataView(bytes.buffer);
    const secondRecord =
      dir.cdOffset +
      46 +
      view.getUint16(dir.cdOffset + 28, true) +
      view.getUint16(dir.cdOffset + 30, true) +
      view.getUint16(dir.cdOffset + 32, true);
    expect(view.getUint32(secondRecord, true)).toBe(0x02014b50);
    view.setUint32(secondRecord + 42, dir.cdOffset, true);

    expect(await inspectZipDirectory(new Blob([bytes]))).toMatchObject({
      kind: 'fallback',
      reason: 'unreadable-directory',
    });
  });

  // Why this test matters: an entry whose local header starts before the
  // central directory can still have data that runs past it; the append
  // would overwrite that data while copying the entry's record unchanged.
  it('falls back when entry data reaches the central directory', async () => {
    const bytes = (
      await makeZip({ 'a.txt': 'hello', 'b.txt': 'world' })
    ).slice();
    const dir = await inspectZipDirectory(new Blob([bytes]));
    if (dir.kind !== 'ok') throw new Error('expected ok');
    const view = new DataView(bytes.buffer);
    const secondRecord =
      dir.cdOffset +
      46 +
      view.getUint16(dir.cdOffset + 28, true) +
      view.getUint16(dir.cdOffset + 30, true) +
      view.getUint16(dir.cdOffset + 32, true);
    expect(view.getUint32(secondRecord, true)).toBe(0x02014b50);
    view.setUint32(secondRecord + 20, 1000, true);

    expect(await inspectZipDirectory(new Blob([bytes]))).toMatchObject({
      kind: 'fallback',
      reason: 'unreadable-directory',
    });
  });

  // Why this test matters: if another writer replaces the zip between
  // directory inspection and createWritable, appending at the old central
  // directory offset would corrupt the replacement even when both files have
  // the same byte size. Re-checking size and lastModified after opening the
  // writable forces a safe fallback without modifying the file.
  it('falls back without writing when file size or lastModified changes after inspection', async () => {
    const firstBytes = await makeZip({ 'a.txt': '11111' });
    const replacementSameSize = await makeZip({ 'a.txt': '22222' });
    expect(replacementSameSize.byteLength).toBe(firstBytes.byteLength);

    const folder = new MockOPFSDirectoryHandle('downloads');
    folder.setStoredContent('rec.zip', firstBytes.slice().buffer);
    const handle = new MockOPFSFileHandle('rec.zip', folder, 'rec.zip');

    const snapshot = await handle.getFile();
    const dir = await inspectZipDirectory(snapshot);
    if (dir.kind !== 'ok') throw new Error('expected ok');

    // Another writer replaces the file with a same-size zip (new lastModified).
    folder.setStoredContent('rec.zip', replacementSameSize.slice().buffer);

    const result = await appendEntriesToZipFile(handle, dir, [
      appendEntry('b.txt', 'world'),
    ]);

    expect(result).toMatchObject({ kind: 'fallback', reason: 'stale-file' });
    const after = new Uint8Array(await (await handle.getFile()).arrayBuffer());
    expect(after).toEqual(replacementSameSize);
  });

  // Why this test matters: a file can count as changed by its time alone,
  // with the same size (a sync tool touching it, or a same-size rewrite).
  // A message that names only the sizes then reads "size 5 -> 5" and hides
  // why the write was refused, so it names both lastModified values too.
  it('names both sizes and both lastModified values in a stale-file message', async () => {
    const folder = new MockOPFSDirectoryHandle('downloads');
    const bytes = await makeZip({ 'a.txt': '11111' });
    folder.setStoredContent('rec.zip', bytes.slice().buffer);
    const handle = new MockOPFSFileHandle('rec.zip', folder, 'rec.zip');
    const current = await handle.getFile();

    const result = await verifyZipFileSnapshot(handle, {
      fileSize: current.size,
      fileLastModified: current.lastModified - 1000,
    });

    expect(result).toMatchObject({ kind: 'fallback', reason: 'stale-file' });
    expect(result?.message).toContain(
      `size ${current.size} -> ${current.size}`
    );
    expect(result?.message).toContain(
      `lastModified ${current.lastModified - 1000} -> ${current.lastModified}`
    );
  });

  // Why this test matters: a directory inspected from a plain Blob carries
  // no lastModified; the stale-file message must say so instead of printing
  // "null", so a size-only check reads apart from a time that changed.
  it('says "not recorded" for the time of a snapshot inspected from a Blob', async () => {
    const folder = new MockOPFSDirectoryHandle('downloads');
    const bytes = await makeZip({ 'a.txt': '11111' });
    const dir = await inspectZipDirectory(new Blob([bytes]));
    if (dir.kind !== 'ok') throw new Error('expected ok');
    folder.setStoredContent(
      'rec.zip',
      (await makeZip({ 'a.txt': '111112222' })).slice().buffer
    );
    const handle = new MockOPFSFileHandle('rec.zip', folder, 'rec.zip');
    const current = await handle.getFile();

    const result = await verifyZipFileSnapshot(handle, dir);

    expect(result?.message).toContain(
      `lastModified not recorded -> ${current.lastModified}`
    );
  });

  // Why this test matters: an append with nothing to add still answers
  // with the file's size and file count, which the caller takes as proof
  // that the file on disk is complete. When another writer replaced the
  // file after the inspection, that answer would describe a file that is
  // no longer there, so the empty append must check the snapshot too.
  it('falls back on an empty append when the file changed after inspection', async () => {
    const firstBytes = await makeZip({ 'a.txt': '11111' });
    const replacementSameSize = await makeZip({ 'a.txt': '22222' });
    const folder = new MockOPFSDirectoryHandle('downloads');
    folder.setStoredContent('rec.zip', firstBytes.slice().buffer);
    const handle = new MockOPFSFileHandle('rec.zip', folder, 'rec.zip');
    const dir = await inspectZipDirectory(await handle.getFile());
    if (dir.kind !== 'ok') throw new Error('expected ok');

    folder.setStoredContent('rec.zip', replacementSameSize.slice().buffer);

    expect(await appendEntriesToZipFile(handle, dir, [])).toMatchObject({
      kind: 'fallback',
      reason: 'stale-file',
    });
    const after = new Uint8Array(await (await handle.getFile()).arrayBuffer());
    expect(after).toEqual(replacementSameSize);
  });

  // Why this test matters: the snapshot check must not turn the common empty
  // append (the zip already holds everything) into a fallback.
  it('returns appended 0 on an empty append to an unchanged file', async () => {
    const bytes = await makeZip({ 'a.txt': '11111' });
    const folder = new MockOPFSDirectoryHandle('downloads');
    folder.setStoredContent('rec.zip', bytes.slice().buffer);
    const handle = new MockOPFSFileHandle('rec.zip', folder, 'rec.zip');
    const dir = await inspectZipDirectory(await handle.getFile());
    if (dir.kind !== 'ok') throw new Error('expected ok');

    expect(await appendEntriesToZipFile(handle, dir, [])).toEqual({
      kind: 'appended',
      bytes: bytes.byteLength,
      fileCount: 1,
      appended: 0,
    });
    const after = new Uint8Array(await (await handle.getFile()).arrayBuffer());
    expect(after).toEqual(bytes);
  });

  // Why this test matters: an archive comment can embed a fake EOCD record
  // whose comment length reaches EOF (for example, an empty directory at
  // offset 0). Accepting the last matching signature would overwrite the zip
  // from offset 0; inspectZipDirectory must fall back when more than one
  // EOCD candidate closes the file.
  it('falls back when an archive comment contains a second EOCD candidate reaching EOF', async () => {
    const fakeEocd = new Uint8Array(22);
    new DataView(fakeEocd.buffer).setUint32(0, 0x06054b50, true);
    const writer = new ZipWriter(new BlobWriter('application/zip'), {
      level: 0,
    });
    await writer.add('a.txt', new TextReader('hello'));
    const bytes = new Uint8Array(
      await (await writer.close(fakeEocd)).arrayBuffer()
    );

    expect(await inspectZipDirectory(new Blob([bytes]))).toMatchObject({
      kind: 'fallback',
      reason: 'unreadable-directory',
    });
  });

  // Why this test matters: when an archive has a long comment and the appended
  // output is shorter than the old file, appendEntriesToZipFile must truncate
  // the file to the new end; without truncate, trailing bytes keep the old
  // EOCD at EOF so readers miss the appended entry.
  it('truncates the file when the appended archive is shorter than the old file', async () => {
    const writer = new ZipWriter(new BlobWriter('application/zip'), {
      level: 0,
    });
    await writer.add('a.txt', new TextReader('hello'));
    const comment = new TextEncoder().encode('c'.repeat(2000));
    const oldBytes = new Uint8Array(
      await (await writer.close(comment)).arrayBuffer()
    );
    const folder = new MockOPFSDirectoryHandle('downloads');
    folder.setStoredContent('rec.zip', oldBytes.slice().buffer);
    const handle = new MockOPFSFileHandle('rec.zip', folder, 'rec.zip');
    const dir = await inspectZipDirectory(await handle.getFile());
    if (dir.kind !== 'ok') throw new Error('expected ok');

    const result = await appendEntriesToZipFile(handle, dir, [
      appendEntry('b.txt', 'world'),
    ]);

    expect(result.kind).toBe('appended');
    if (result.kind !== 'appended') return;
    expect(result.bytes).toBeLessThan(oldBytes.byteLength);
    const updated = await handle.getFile();
    expect(updated.size).toBe(result.bytes);
    const entries = await readAllEntries(updated);
    expect([...entries.keys()].sort()).toEqual(['a.txt', 'b.txt']);
  });

  // Why this test matters: when both a Zip64 EOCD and a standard EOCD are
  // present, any non-sentinel standard EOCD field that disagrees with the
  // Zip64 EOCD indicates a malformed or polyglot archive and must fall back.
  it('falls back with zip64-mismatch when non-sentinel EOCD fields disagree with Zip64 EOCD', async () => {
    const bytes = (
      await makeZip({ 'a.txt': 'hello' }, { zip64: true })
    ).slice();
    const view = new DataView(bytes.buffer);
    const eocdOff = bytes.byteLength - 22;
    expect(view.getUint32(eocdOff, true)).toBe(0x06054b50);
    // Replace the Zip64 sentinel in standard EOCD totalEntries with a wrong count.
    view.setUint16(eocdOff + 10, 99, true);

    expect(await inspectZipDirectory(new Blob([bytes]))).toMatchObject({
      kind: 'fallback',
      reason: 'zip64-mismatch',
    });
  });

  // Why this test matters: directory caps prevent a crafted zip header from
  // triggering unbounded allocation or loops; exceeding either maxEntries or
  // maxDirectoryBytes must fall back at the bounds check.
  it('falls back when declared entry count or directory byte size exceeds safety caps', async () => {
    // 1. Entry count over maxEntries (using Zip64 EOCD)
    const overEntries = (
      await makeZip({ 'a.txt': 'hello' }, { zip64: true })
    ).slice();
    const eocdOff = overEntries.byteLength - 22;
    const locOff = eocdOff - 20;
    const view = new DataView(overEntries.buffer);
    const z64Off = Number(view.getBigUint64(locOff + 8, true));
    const overCount = BigInt(ZIP_APPEND_DIRECTORY_LIMITS.maxEntries + 1);
    view.setBigUint64(z64Off + 24, overCount, true);
    view.setBigUint64(z64Off + 32, overCount, true);

    const entriesRes = await inspectZipDirectory(new Blob([overEntries]));
    expect(entriesRes).toMatchObject({
      kind: 'fallback',
      reason: 'unreadable-directory',
      message: expect.stringContaining('safety caps'),
    });

    // 2. Directory byte size over maxDirectoryBytes
    const overBytes = ZIP_APPEND_DIRECTORY_LIMITS.maxDirectoryBytes + 1;
    const tail = new Uint8Array(22);
    const tailView = new DataView(tail.buffer);
    tailView.setUint32(0, 0x06054b50, true);
    tailView.setUint16(8, 1, true);
    tailView.setUint16(10, 1, true);
    tailView.setUint32(12, overBytes, true);
    tailView.setUint32(16, 0, true);
    const fakeLargeZip = new Blob([new Uint8Array(overBytes), tail]);

    const bytesRes = await inspectZipDirectory(fakeLargeZip);
    expect(bytesRes).toMatchObject({
      kind: 'fallback',
      reason: 'unreadable-directory',
      message: expect.stringContaining('safety caps'),
    });
  });

  // Why this test matters: when the UTF-8 flag (bit 11) is unset, ZIP filenames
  // use CP437 rather than UTF-8; decoding non-ASCII CP437 bytes as UTF-8 would
  // disagree with zip.js and cause tryAppendZip to append duplicate entries.
  it('falls back on non-ASCII entry filenames without the UTF-8 flag while accepting UTF-8 names', async () => {
    const utf8Bytes = await makeZip({ 'images/café.jpg': 'hello' });
    expect(await inspectZipDirectory(new Blob([utf8Bytes]))).toMatchObject({
      kind: 'ok',
    });

    const cp437Bytes = utf8Bytes.slice();
    const cdStart = cp437Bytes.findIndex(
      (_, i) =>
        cp437Bytes[i] === 0x50 &&
        cp437Bytes[i + 1] === 0x4b &&
        cp437Bytes[i + 2] === 0x01 &&
        cp437Bytes[i + 3] === 0x02
    );
    expect(cdStart).toBeGreaterThan(0);
    // Clear bit 11 (FLAG_UTF8 = 0x0800 -> byte +9 bit 0x08).
    cp437Bytes[cdStart + 9] = (cp437Bytes[cdStart + 9] ?? 0) & ~0x08;

    expect(await inspectZipDirectory(new Blob([cp437Bytes]))).toMatchObject({
      kind: 'fallback',
      reason: 'unreadable-directory',
    });
  });

  // Why this test matters: an archive at the directory cap passes inspection,
  // but appending another entry would produce an output directory exceeding
  // ZIP_APPEND_DIRECTORY_LIMITS that read-back would reject.
  it('falls back when appending would exceed the output directory entry or byte caps', async () => {
    const oldBytes = await makeZip({ 'a.txt': 'hello' });
    const folder = new MockOPFSDirectoryHandle('downloads');
    folder.setStoredContent('rec.zip', oldBytes.slice().buffer);
    const handle = new MockOPFSFileHandle('rec.zip', folder, 'rec.zip');
    const dir = await inspectZipDirectory(await handle.getFile());
    if (dir.kind !== 'ok') throw new Error('expected ok');

    const atEntryCap = {
      ...dir,
      entryCount: ZIP_APPEND_DIRECTORY_LIMITS.maxEntries,
    };
    expect(
      await appendEntriesToZipFile(handle, atEntryCap, [
        appendEntry('b.txt', 'world'),
      ])
    ).toMatchObject({ kind: 'fallback', reason: 'unreadable-directory' });

    const atByteCap = {
      ...dir,
      cdSize: ZIP_APPEND_DIRECTORY_LIMITS.maxDirectoryBytes,
    };
    expect(
      await appendEntriesToZipFile(handle, atByteCap, [
        appendEntry('b.txt', 'world'),
      ])
    ).toMatchObject({ kind: 'fallback', reason: 'unreadable-directory' });

    const after = new Uint8Array(await (await handle.getFile()).arrayBuffer());
    expect(after).toEqual(oldBytes);
  });

  // Why this test matters: the standard end record's entries-on-this-disk
  // count is a field like the others; when it is no Zip64 sentinel and
  // disagrees with the Zip64 record, the archive is malformed or a polyglot
  // and must fall back like a mismatch in any other field.
  it('falls back with zip64-mismatch when the EOCD entries-on-disk count disagrees', async () => {
    const bytes = (
      await makeZip({ 'a.txt': 'hello' }, { zip64: true })
    ).slice();
    const view = new DataView(bytes.buffer);
    view.setUint16(bytes.byteLength - 22 + 8, 99, true);

    expect(await inspectZipDirectory(new Blob([bytes]))).toMatchObject({
      kind: 'fallback',
      reason: 'zip64-mismatch',
    });
  });

  // Why this test matters: a Zip64 end record declares its own length; one
  // that claims to run past the locator overlaps the records after it and
  // cannot be trusted, even though its fixed 56 bytes fit. 56 is a writer
  // that stores the total length instead of the 44 after the size field:
  // refused on purpose, so such a zip gets the rebuild.
  it.each([10_000, 56])(
    'falls back with zip64-mismatch when the Zip64 EOCD record length %i runs past the locator',
    async (recordSize) => {
      const bytes = (
        await makeZip({ 'a.txt': 'hello' }, { zip64: true })
      ).slice();
      const view = new DataView(bytes.buffer);
      const locOff = bytes.byteLength - 22 - 20;
      const z64Off = Number(view.getBigUint64(locOff + 8, true));
      expect(view.getBigUint64(z64Off + 4, true)).toBe(44n);
      view.setBigUint64(z64Off + 4, BigInt(recordSize), true);

      expect(await inspectZipDirectory(new Blob([bytes]))).toMatchObject({
        kind: 'fallback',
        reason: 'zip64-mismatch',
      });
    }
  );

  // Why this test matters: a progress listener belongs to the UI; when it
  // throws, the append must still finish, since aborting would throw away a
  // write that was going well over a display error.
  it('finishes the append when the progress listener throws', async () => {
    const oldBytes = await makeZip({ 'a.txt': 'hello' });
    const folder = new MockOPFSDirectoryHandle('downloads');
    folder.setStoredContent('rec.zip', oldBytes.slice().buffer);
    const handle = new MockOPFSFileHandle('rec.zip', folder, 'rec.zip');
    const dir = await inspectZipDirectory(await handle.getFile());
    if (dir.kind !== 'ok') throw new Error('expected ok');

    const result = await appendEntriesToZipFile(
      handle,
      dir,
      [appendEntry('b.txt', 'world')],
      {
        onProgress: () => {
          throw new Error('listener failed');
        },
      }
    );

    expect(result).toMatchObject({ kind: 'appended', appended: 1 });
    const entries = await readAllEntries(await handle.getFile());
    expect([...entries.keys()].sort()).toEqual(['a.txt', 'b.txt']);
  });

  // Why this test matters: a zip header stores a name's length in 16 bits;
  // a longer name would be written with a wrapped length and corrupt the
  // archive, so it must be refused before the file is opened for writing.
  it('refuses an entry name longer than 65535 bytes and leaves the file unchanged', async () => {
    const oldBytes = await makeZip({ 'a.txt': 'hello' });
    const folder = new MockOPFSDirectoryHandle('downloads');
    folder.setStoredContent('rec.zip', oldBytes.slice().buffer);
    const handle = new MockOPFSFileHandle('rec.zip', folder, 'rec.zip');
    const dir = await inspectZipDirectory(await handle.getFile());
    if (dir.kind !== 'ok') throw new Error('expected ok');
    const createWritable = vi.spyOn(handle, 'createWritable');

    await expect(
      appendEntriesToZipFile(handle, dir, [
        appendEntry(`d/${'x'.repeat(65_534)}`, 'long'),
      ])
    ).rejects.toThrow(/65535/);
    expect(createWritable).not.toHaveBeenCalled();
    const after = new Uint8Array(await (await handle.getFile()).arrayBuffer());
    expect(after).toEqual(oldBytes);
  });
});
