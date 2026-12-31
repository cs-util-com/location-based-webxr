/**
 * Why these tests matter: the handle is the one way back to a scan whose copy
 * is gone without searching for the file by hand, and it must never open the
 * file of another scan.
 */
import { describe, expect, it } from 'vitest';
import type { KeyValueStore } from './key-value-db';
import { createScanFileHandles } from './scan-file-handles';

const handle = (name: string) =>
  ({
    kind: 'file',
    name,
    getFile: () => Promise.reject(new Error('unused')),
  }) as unknown as FileSystemFileHandle;

function memory(broken: Partial<KeyValueStore> = {}) {
  const map = new Map<string, unknown>();
  const store: KeyValueStore = {
    get: (key) => Promise.resolve(map.get(key)),
    put: (key, value) => Promise.resolve(void map.set(key, value)),
    delete: (key) => Promise.resolve(void map.delete(key)),
    keys: () => Promise.resolve([...map.keys()]),
    ...broken,
  };
  return { map, store };
}

describe('createScanFileHandles', () => {
  it('gives the file back by its scan and no other', async () => {
    const files = createScanFileHandles(memory().store);
    await files.remember('a', handle('a.zip'));
    expect((await files.recall('a'))?.name).toBe('a.zip');
    expect(await files.recall('b')).toBeNull();
  });

  // Why: nothing else ever removes one, so they would pile up.
  it('keeps the newest only', async () => {
    const { map, store } = memory();
    const files = createScanFileHandles(store);
    await files.remember('a', handle('a.zip'));
    await files.remember('b', handle('b.zip'));
    expect([...map.keys()]).toEqual(['b']);
  });

  // Why: the recorder calls it between the scan and the way on.
  it('never rejects, whatever the store does', async () => {
    const no = () => Promise.reject(new Error('blocked'));
    for (const store of [null, memory({ keys: no, put: no, get: no }).store]) {
      const files = createScanFileHandles(store);
      await files.remember('a', handle('a.zip'));
      expect(await files.recall('a')).toBeNull();
      await files.forget('a');
    }
  });
});
