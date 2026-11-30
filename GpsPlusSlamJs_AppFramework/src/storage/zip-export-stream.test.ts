import { describe, expect, it, vi } from 'vitest';
import { BlobReader, Uint8ArrayWriter, ZipReader } from '@zip.js/zip.js';
import {
  MockOPFSDirectoryHandle,
  MockOPFSFileHandle,
} from '../test-utils/browser-mocks';
import { streamSessionZipToFile } from './zip-export';

async function sessionFolder(): Promise<MockOPFSDirectoryHandle> {
  const session = new MockOPFSDirectoryHandle('recording-x');
  session.setStoredContent('session.json', '{"v":1}');
  const actions = (await session.getDirectoryHandle('actions', {
    create: true,
  })) as MockOPFSDirectoryHandle;
  actions.setStoredContent('000001.json', '{"type":"a"}');
  return session;
}

const blobOf = (text: string) => () => Promise.resolve(new Blob([text]));

async function entriesOf(bytes: ArrayBuffer): Promise<Map<string, string>> {
  const reader = new ZipReader(new BlobReader(new Blob([bytes])));
  const out = new Map<string, string>();
  for (const entry of await reader.getEntries()) {
    if (entry.directory) continue;
    const data = await entry.getData(new Uint8ArrayWriter());
    out.set(entry.filename, new TextDecoder().decode(data));
  }
  await reader.close();
  return out;
}

describe('streamSessionZipToFile', () => {
  // Why this test matters: completing an unfinished recording rewrites the
  // user's zip from the browser copy; entries only the old zip holds
  // (sparse/, qr/, diagnostics/) must survive the rewrite, a path the
  // rebuild produces must come from the rebuild, and the byte count must
  // equal what landed in the file, since a delete rests on that equality.
  it('streams the session, the contributors and the carried entries into the file', async () => {
    const session = await sessionFolder();
    const parent = new MockOPFSDirectoryHandle('picked');
    const file = new MockOPFSFileHandle('rec.zip', parent, 'rec.zip');
    const progress = vi.fn();
    const staleRead = vi.fn(blobOf('stale'));

    const result = await streamSessionZipToFile(session, file, {
      contributors: [
        {
          subdir: 'refPoints',
          contribute: async (add) => {
            await add('1.json', new Blob(['ref']));
            return 1;
          },
        },
      ],
      carryOver: [
        { path: 'sparse/0/cameras.txt', read: blobOf('cams') },
        { path: 'diagnostics/session-log.txt', read: blobOf('log') },
        { path: 'actions/000001.json', read: staleRead },
      ],
      onProgress: progress,
    });

    const stored = parent.getStoredContent('rec.zip');
    expect(stored?.byteLength).toBe(result.bytes);
    expect(result.carried).toBe(2);
    expect(result.fileCount).toBe(5);
    const entries = await entriesOf(stored ?? new ArrayBuffer(0));
    expect(entries.get('actions/000001.json')).toBe('{"type":"a"}');
    expect(entries.get('session.json')).toBe('{"v":1}');
    expect(entries.get('refPoints/1.json')).toBe('ref');
    expect(entries.get('sparse/0/cameras.txt')).toBe('cams');
    expect(entries.get('diagnostics/session-log.txt')).toBe('log');
    expect(progress).toHaveBeenCalledTimes(2);
    // The entry the rebuild produced is never read from the old archive.
    expect(staleRead).not.toHaveBeenCalled();
  });

  // Why this test matters: a write that fails half-way must leave the
  // user's zip exactly as it was; only abort discards the swap file, a
  // close would commit a truncated archive over it.
  it('aborts the writable on a failure and leaves the earlier content', async () => {
    const session = await sessionFolder();
    const parent = new MockOPFSDirectoryHandle('picked');
    parent.setStoredContent('rec.zip', 'old zip');
    const file = new MockOPFSFileHandle('rec.zip', parent, 'rec.zip');
    const writable = await file.createWritable();
    (writable.write as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new Error('QuotaExceededError')
    );
    vi.spyOn(file, 'createWritable').mockResolvedValue(writable);

    await expect(streamSessionZipToFile(session, file)).rejects.toThrow(
      'QuotaExceededError'
    );
    expect(writable.abort).toHaveBeenCalled();
    expect(writable.close).not.toHaveBeenCalled();
    expect(parent.getStoredContentAsString('rec.zip')).toBe('old zip');
  });
});
