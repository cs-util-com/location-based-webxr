import { MockOPFSDirectoryHandle } from 'gps-plus-slam-app-framework/test-utils/browser-mocks';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { APP_DIR } from '../storage/session-folders';
import { keepZipOnly, recallZipOnly } from './unfinished-recordings-app';

const ref = { scenarioName: 'park', sessionName: 'recording-1' };

/** This page's storage with the folder of `ref`; gives its scenario folder. */
async function storage() {
  const root = new MockOPFSDirectoryHandle('root');
  let folder: FileSystemDirectoryHandle = root;
  for (const name of [APP_DIR, 'scenarios', ref.scenarioName]) {
    folder = await folder.getDirectoryHandle(name, { create: true });
  }
  await folder.getDirectoryHandle(ref.sessionName, { create: true });
  const getDirectory = vi.fn(() => Promise.resolve(root));
  vi.stubGlobal('navigator', { storage: { getDirectory } });
  return { scenario: folder, getDirectory };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('what only the zip has, bound to this page', () => {
  // Why this test matters: dropped on the way to the storage, the doubt would
  // leave no sign when there is no room, and the next start would delete the
  // only whole copy by names and sizes.
  it('hands the doubt on, so that a sign stays when nothing can be kept', async () => {
    const { scenario } = await storage();
    const noZip = new Blob(['x']);
    const sign = () => scenario.getFileHandle(`${ref.sessionName}.zip-only`);
    await expect(keepZipOnly(ref, noZip)).rejects.toThrow();
    await expect(sign()).rejects.toThrow();
    await expect(keepZipOnly(ref, noZip, { inDoubt: true })).rejects.toThrow();
    expect((await (await sign()).getFile()).size).toBe(0);
  });

  // Why this test matters: a complete zip must still be writable from the
  // browser copy when the storage does not say what else was kept.
  it('recalls nothing when the storage does not answer', async () => {
    const { getDirectory } = await storage();
    getDirectory.mockRejectedValue(new Error('no storage'));
    expect(await recallZipOnly(ref)).toEqual([]);
  });
});
