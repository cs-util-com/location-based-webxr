import { describe, it, expect, vi } from 'vitest';
import { dropEmptyFile } from './drop-empty-file';
import { MockFSDirectoryHandle } from '../test-utils/browser-mocks';

const exists = async (dir: FileSystemDirectoryHandle, name: string) =>
  dir.getFileHandle(name).then(
    () => true,
    () => false
  );

describe('dropEmptyFile', () => {
  // Why this test matters: a write refused after its file was created (a full
  // disk refuses the write, not the create) leaves a 0-byte file, and a
  // loader that finds it fails to parse it. Removing it makes "the file is
  // missing" true, which is what the user is told.
  it('removes an empty file', async () => {
    const dir = new MockFSDirectoryHandle('session');
    dir.addFile('session.json', '');

    await dropEmptyFile(dir, 'session.json');

    expect(await exists(dir, 'session.json')).toBe(false);
  });

  // Why this test matters: an aborted write keeps the earlier content; a
  // complete earlier file must never be deleted by the cleanup.
  it('keeps a file with content', async () => {
    const dir = new MockFSDirectoryHandle('session');
    dir.addFile('session.json', '{"version":1}');

    await dropEmptyFile(dir, 'session.json');

    expect(await exists(dir, 'session.json')).toBe(true);
  });

  // Why this test matters: when the create itself failed there is nothing to
  // drop, and the cleanup runs on an error path, so it must not throw.
  it('does nothing and does not throw for an absent file', async () => {
    const dir = new MockFSDirectoryHandle('session');

    await expect(dropEmptyFile(dir, 'session.json')).resolves.toBeUndefined();
  });

  // Why this test matters: best effort on an error path: a folder that
  // refuses the removal must not replace the original write error.
  it('does not throw when the removal is refused, and warns', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const dir = new MockFSDirectoryHandle('session');
    dir.addFile('session.json', '');
    dir.removeEntry = () => Promise.reject(new Error('NoModificationAllowed'));

    await expect(dropEmptyFile(dir, 'session.json')).resolves.toBeUndefined();
    // An empty file left behind must be explainable from the logs.
    expect(warn).toHaveBeenCalledWith(
      expect.anything(),
      expect.stringContaining('session.json'),
      expect.any(Error)
    );
    warn.mockRestore();
  });
});
