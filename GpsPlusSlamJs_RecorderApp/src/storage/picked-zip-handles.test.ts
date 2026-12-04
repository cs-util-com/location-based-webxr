import { describe, expect, it } from 'vitest';
import type { KeyValueStore } from 'gps-plus-slam-app-framework/storage/key-value-db';
import { createPickedZipHandles } from './picked-zip-handles';

function memoryStore(): KeyValueStore & { map: Map<string, unknown> } {
  const map = new Map<string, unknown>();
  return {
    map,
    get: (key) => Promise.resolve(map.get(key)),
    put: (key, value) => {
      map.set(key, value);
      return Promise.resolve();
    },
    delete: (key) => {
      map.delete(key);
      return Promise.resolve();
    },
    keys: () => Promise.resolve([...map.keys()]),
  };
}

const handle = {
  kind: 'file',
  name: 'walk.zip',
  getFile: () => Promise.resolve(new File([], 'walk.zip')),
} as unknown as FileSystemFileHandle;

describe('createPickedZipHandles', () => {
  // Why this test matters: the kept handle is what lets "complete into the
  // same file" skip the picker; it must round-trip and be forgotten on
  // release.
  it('remembers, recalls and forgets a handle by session', async () => {
    const handles = createPickedZipHandles(memoryStore());
    await handles.remember('rec-1', handle);
    expect(await handles.recall('rec-1')).toBe(handle);
    await handles.forget('rec-1');
    expect(await handles.recall('rec-1')).toBeNull();
  });

  // Why this test matters: a failing store or a stored value that is no
  // file handle only means the user picks the file again; nothing rejects.
  it('never rejects and trusts only file handles', async () => {
    const store = memoryStore();
    store.map.set('rec-2', { kind: 'directory', name: 'x' });
    expect(await createPickedZipHandles(store).recall('rec-2')).toBeNull();
    const failing: KeyValueStore = {
      get: () => Promise.reject(new Error('blocked')),
      put: () => Promise.reject(new Error('blocked')),
      delete: () => Promise.reject(new Error('blocked')),
      keys: () => Promise.reject(new Error('blocked')),
    };
    const handles = createPickedZipHandles(failing);
    await expect(handles.remember('rec-1', handle)).resolves.toBeUndefined();
    expect(await handles.recall('rec-1')).toBeNull();
    await expect(handles.forget('rec-1')).resolves.toBeUndefined();
    expect(await createPickedZipHandles(null).recall('rec-1')).toBeNull();
  });
});
