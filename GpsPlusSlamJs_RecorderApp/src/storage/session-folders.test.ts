import { describe, expect, it, vi } from 'vitest';
import { MockOPFSDirectoryHandle } from 'gps-plus-slam-app-framework/test-utils/browser-mocks';
import {
  countFolderFiles,
  deleteSessionFolder,
  isFolderName,
  listSessionFiles,
  listSessionFolders,
  measureFolder,
  openZipOnlyFile,
  openScenarioFolder,
  openSessionFolder,
  sessionLockKey,
} from './session-folders';

async function sub(
  parent: MockOPFSDirectoryHandle,
  name: string
): Promise<MockOPFSDirectoryHandle> {
  return (await parent.getDirectoryHandle(name, {
    create: true,
  })) as MockOPFSDirectoryHandle;
}

async function app() {
  const appDir = new MockOPFSDirectoryHandle('gps-plus-slam');
  const scenario = await sub(await sub(appDir, 'scenarios'), 'park');
  (await sub(scenario, 'refPoints')).setStoredContent('p.json', '{}');
  const a = await sub(scenario, 'recording-a');
  (await sub(a, 'actions')).setStoredContent('000001.json', '{}');
  (await sub(a, 'images')).setStoredContent('1.jpg', 'x');
  (await sub(scenario, 'recording-b')).setStoredContent('session.json', '{}');
  await sub(scenario, 'stray');
  (await sub(await sub(appDir, 'sessions'), 'old')).setStoredContent(
    'session.json',
    '{}'
  );
  (await sub(appDir, 'tour-viewer')).setStoredContent('t.json', '{}');
  appDir.setStoredContent('pending-exports.json', '{}');
  return { appDir, scenario };
}

describe('session folders', () => {
  // Why this test matters: the list is what housekeeping may offer and
  // delete; refPoints/, a stray folder and the Tour Viewer's folder must
  // never be in it, and both layouts must be.
  it('lists only recordings, scenarios first, then the flat layout', async () => {
    const { appDir } = await app();
    expect(await listSessionFolders(appDir)).toEqual([
      { scenarioName: 'park', sessionName: 'recording-a' },
      { scenarioName: 'park', sessionName: 'recording-b' },
      { scenarioName: '', sessionName: 'old' },
    ]);
    expect(
      await listSessionFolders(new MockOPFSDirectoryHandle('empty'))
    ).toEqual([]);
  });

  // Why this test matters: the delete is irreversible; it removes exactly
  // one session folder, refuses refPoints/ and unsafe names, and leaves
  // everything beside it.
  it('deletes exactly one session folder', async () => {
    const { appDir, scenario } = await app();
    const ref = { scenarioName: 'park', sessionName: 'recording-a' };
    expect(await deleteSessionFolder(appDir, ref)).toBe('deleted');
    expect(await deleteSessionFolder(appDir, ref)).toBe('absent');
    expect(
      await deleteSessionFolder(appDir, {
        scenarioName: 'gone',
        sessionName: 'x',
      })
    ).toBe('absent');
    await expect(
      deleteSessionFolder(appDir, {
        scenarioName: 'park',
        sessionName: 'refPoints',
      })
    ).rejects.toThrow('Not a session folder');
    await expect(
      deleteSessionFolder(appDir, { scenarioName: '..', sessionName: 'x' })
    ).rejects.toThrow('Not a session folder');
    const left: string[] = [];
    for await (const name of scenario.keys()) left.push(name);
    expect(left.sort()).toEqual(['recording-b', 'refPoints', 'stray']);
    expect(
      await deleteSessionFolder(appDir, {
        scenarioName: '',
        sessionName: 'old',
      })
    ).toBe('deleted');
    expect(appDir.getStoredContentAsString('pending-exports.json')).toBe('{}');
    await expect(
      appDir.getDirectoryHandle('tour-viewer')
    ).resolves.toBeDefined();
  });

  // Why this test matters: the file beside the folder holds what only the zip
  // has. It must never be offered as a recording, must outlive nothing, and
  // must not go before the folder: a delete that stops half way would leave
  // a recording that is poorer than it was.
  it('takes the file beside the folder along, after the folder', async () => {
    const { appDir, scenario } = await app();
    const ref = { scenarioName: 'park', sessionName: 'recording-a' };
    const before = await listSessionFolders(appDir);
    await openZipOnlyFile(appDir, ref, { create: true });
    await openZipOnlyFile(
      appDir,
      { ...ref, sessionName: 'recording-b' },
      { create: true }
    );
    expect(await listSessionFolders(appDir)).toEqual(before);

    const remove = vi.spyOn(scenario, 'removeEntry');
    remove.mockRejectedValueOnce(new Error('refused'));
    await expect(deleteSessionFolder(appDir, ref)).rejects.toThrow('refused');
    expect(await openZipOnlyFile(appDir, ref)).not.toBeNull();

    // Cut short between the two: the next delete finishes it.
    await scenario.removeEntry('recording-a', { recursive: true });
    expect(await deleteSessionFolder(appDir, ref)).toBe('absent');
    expect(await openZipOnlyFile(appDir, ref)).toBeNull();
    expect(
      await openZipOnlyFile(appDir, { ...ref, sessionName: 'recording-b' })
    ).not.toBeNull();
  });

  // Why this test matters: a card shows how many images and bytes the
  // browser copy holds; nested folders must count, and only image files
  // are images.
  it('measures a folder: images and bytes, nested included', async () => {
    const { appDir } = await app();
    const folder = await openSessionFolder(appDir, {
      scenarioName: 'park',
      sessionName: 'recording-a',
    });
    expect(folder && (await measureFolder(folder))).toEqual({
      images: 1,
      bytes: 3,
    });
  });

  // Why this test matters: zip matching compares every file of a session
  // folder against the zip writer's relative path mapping and exact byte size,
  // and tells images apart from other files for the "misses N images" label.
  it('lists every file under a session folder with zip-relative paths and sizes', async () => {
    const { appDir } = await app();
    const folder = await openSessionFolder(appDir, {
      scenarioName: 'park',
      sessionName: 'recording-a',
    });
    expect(folder && (await listSessionFiles(folder))).toEqual([
      { relativePath: 'actions/000001.json', size: 2, isImage: false },
      { relativePath: 'images/1.jpg', size: 1, isImage: true },
    ]);
  });

  // Why this test matters: the lock key must be one per folder across both
  // layouts, or a live recording's lock would not cover its folder.
  it('opens folders and names their lock keys', async () => {
    const { appDir } = await app();
    const ref = { scenarioName: 'park', sessionName: 'recording-a' };
    expect(sessionLockKey(ref)).toBe('scenarios/park/recording-a');
    expect(sessionLockKey({ scenarioName: '', sessionName: 'old' })).toBe(
      'sessions/old'
    );
    const folder = await openSessionFolder(appDir, ref);
    expect(folder && (await countFolderFiles(folder))).toBe(2);
    expect(
      await openSessionFolder(appDir, { ...ref, sessionName: 'nope' })
    ).toBeNull();
    expect((await openScenarioFolder(appDir, ref))?.name).toBe('park');
    expect(
      await openScenarioFolder(appDir, { scenarioName: '', sessionName: 'old' })
    ).toBeNull();
    expect(['a', 'a/b', '..', ''].map((name) => isFolderName(name))).toEqual([
      true,
      false,
      false,
      false,
    ]);
  });
});
