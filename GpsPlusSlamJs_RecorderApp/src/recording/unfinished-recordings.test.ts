import { describe, expect, it, vi } from 'vitest';
import { MockOPFSDirectoryHandle } from 'gps-plus-slam-app-framework/test-utils/browser-mocks';
import { createPendingExportStore } from '../storage/pending-exports';
import type { PickedZipHandles } from '../storage/picked-zip-handles';
import { SESSION_LOCK_PREFIX } from '../storage/session-folders';
import {
  loadUnfinished,
  releaseUnfinished,
  type UnfinishedDeps,
} from './unfinished-recordings';

const S1 = 'recording-2026-01-02_10-00-00utc';
const S2 = 'recording-2026-01-02_11-00-00utc';

async function dir(
  parent: MockOPFSDirectoryHandle,
  name: string
): Promise<MockOPFSDirectoryHandle> {
  return (await parent.getDirectoryHandle(name, {
    create: true,
  })) as MockOPFSDirectoryHandle;
}

async function addSession(
  parent: MockOPFSDirectoryHandle,
  name: string
): Promise<MockOPFSDirectoryHandle> {
  const session = await dir(parent, name);
  (await dir(session, 'actions')).setStoredContent(
    '000001.json',
    `{"n":"${name}"}`
  );
  return session;
}

/** An app folder with one scenario and its reference points. */
async function world() {
  const appDir = new MockOPFSDirectoryHandle('gps-plus-slam');
  const scenario = await dir(await dir(appDir, 'scenarios'), 'park');
  (await dir(scenario, 'refPoints')).setStoredContent('p.json', '{"ref":1}');
  (await dir(appDir, 'tour-viewer')).setStoredContent('t.json', '{}');
  const held = new Set<string>();
  const list = createPendingExportStore(() => Promise.resolve(appDir));
  const handles: PickedZipHandles = {
    remember: vi.fn(() => Promise.resolve()),
    recall: vi.fn(() => Promise.resolve(null)),
    forget: vi.fn(() => Promise.resolve()),
  };
  const deps: UnfinishedDeps = {
    appDir: () => Promise.resolve(appDir),
    list,
    locks: {
      query: () =>
        Promise.resolve({
          held: [...held].map((key) => ({
            name: SESSION_LOCK_PREFIX + key,
            mode: 'exclusive' as const,
            clientId: 'other',
          })),
          pending: [],
        }),
      request: vi.fn(),
    },
    ownLockKeys: () => new Set(),
    handles,
    isCurrentSession: () => false,
    resetSessionHandles: vi.fn(),
    isRecordingActive: () => false,
  };
  return { appDir, scenario, held, list, deps };
}

const verified = {
  kind: 'verified-write',
  bytes: 10,
  sizeReadBack: 10,
  filesInZip: 1,
} as const;
const ref1 = { scenarioName: 'park', sessionName: S1 };

describe('loadUnfinished', () => {
  // Why this test matters: a recording of an older version, or one whose
  // entry was lost, still holds the user's only copy; it must be listed
  // even without an entry, the legacy flat layout included, while the
  // scenario's refPoints/ is never taken for a recording.
  it('lists entries and the folders without one, both layouts', async () => {
    const { appDir, scenario, list, deps } = await world();
    await addSession(scenario, S1);
    await addSession(scenario, S2);
    await addSession(await dir(appDir, 'sessions'), 'old-session');
    await list.add({ ...ref1, recordedAt: 5 });

    const found = await loadUnfinished(deps);

    expect(found.entries.map((e) => e.sessionName)).toEqual([S1]);
    expect(found.unlisted).toEqual([
      {
        scenarioName: 'park',
        sessionName: S2,
        recordedAt: Date.UTC(2026, 0, 2, 11),
      },
      { scenarioName: '', sessionName: 'old-session', recordedAt: null },
    ]);
  });

  // Why this test matters: a folder locked by another page is a live
  // recording there; listing it would offer to delete it under its feet.
  it('never lists a folder another page holds, with or without entry', async () => {
    const { scenario, held, list, deps } = await world();
    await addSession(scenario, S1);
    await addSession(scenario, S2);
    await list.add({ ...ref1, recordedAt: 5 });
    held.add(`scenarios/park/${S1}`);
    held.add(`scenarios/park/${S2}`);

    expect(await loadUnfinished(deps)).toEqual({ entries: [], unlisted: [] });
    expect((await list.list()).map((e) => e.sessionName)).toEqual([S1]);
  });

  // Why this test matters: an entry whose folder is gone would be a card
  // with nothing behind it; a load drops it, and the file handle kept for
  // it, which nothing would ever forget otherwise.
  it('drops an entry whose folder is gone, and its kept handle', async () => {
    const { list, deps } = await world();
    await list.add({ ...ref1, recordedAt: 5 });

    expect((await loadUnfinished(deps)).entries).toEqual([]);
    expect(await list.list()).toEqual([]);
    expect(deps.handles.forget).toHaveBeenCalledWith(S1);
  });
});

describe('releaseUnfinished', () => {
  // Why this test matters: the delete is the one irreversible step; it may
  // remove exactly the session folder and nothing beside it.
  it('deletes exactly the session folder', async () => {
    const { appDir, scenario, list, deps } = await world();
    await addSession(scenario, S1);
    await addSession(scenario, S2);
    await list.add({ ...ref1, recordedAt: 5 });

    expect(await releaseUnfinished(ref1, verified, deps)).toEqual({
      kind: 'released',
    });

    const names: string[] = [];
    for await (const name of scenario.keys()) names.push(name);
    expect(names.sort()).toEqual([S2, 'refPoints']);
    expect(await list.list()).toEqual([]);
    expect(
      (await dir(appDir, 'tour-viewer')).getStoredContentAsString('t.json')
    ).toBe('{}');
    expect(deps.handles.forget).toHaveBeenCalledWith(S1);
  });

  // Why this test matters: without a size that matches, or with files the
  // zip does not hold, or with a lock held elsewhere, nothing is deleted.
  it('refuses without proof, after growth, and under a foreign lock', async () => {
    const { scenario, held, deps } = await world();
    await addSession(scenario, S1);

    expect(
      await releaseUnfinished(ref1, { ...verified, sizeReadBack: 9 }, deps)
    ).toEqual({ kind: 'refused', reason: 'unproven' });
    expect(
      await releaseUnfinished(ref1, { ...verified, sizeReadBack: null }, deps)
    ).toEqual({ kind: 'refused', reason: 'unproven' });
    expect(
      await releaseUnfinished(ref1, { ...verified, filesInZip: 0 }, deps)
    ).toEqual({ kind: 'refused', reason: 'grown' });
    held.add(`scenarios/park/${S1}`);
    expect(
      await releaseUnfinished(
        ref1,
        { kind: 'accepted-loss', confirmed: true },
        deps
      )
    ).toEqual({ kind: 'refused', reason: 'locked' });
    expect(await deps.list.list()).toEqual([]);
    await expect(scenario.getDirectoryHandle(S1)).resolves.toBeDefined();
  });

  // Why this test matters: a crash between the delete and the entry's
  // removal must leave neither a dead card nor the folder listed as an
  // unknown recording; the next load finishes the release.
  it('finishes a release a crash cut between delete and entry removal', async () => {
    const { scenario, list, deps } = await world();
    await addSession(scenario, S1);
    await list.add({ ...ref1, recordedAt: 5 });
    const crashing = {
      ...deps,
      list: { ...list, remove: () => Promise.reject(new Error('crash')) },
    };

    expect(await releaseUnfinished(ref1, verified, crashing)).toEqual({
      kind: 'refused',
      reason: 'storage-failed',
    });
    expect((await list.list())[0]?.released).toBe(true);

    expect(await loadUnfinished(deps)).toEqual({ entries: [], unlisted: [] });
    expect(await list.list()).toEqual([]);
  });

  // Why this test matters: a crash after the mark but before the delete
  // leaves a released entry and its folder; the load deletes it, since the
  // proof was given before the mark.
  it('finishes a release a crash cut before the delete', async () => {
    const { scenario, list, deps } = await world();
    await addSession(scenario, S1);
    await list.markReleased({ ...ref1, recordedAt: 5 });

    expect(await loadUnfinished(deps)).toEqual({ entries: [], unlisted: [] });
    await expect(scenario.getDirectoryHandle(S1)).rejects.toThrow();
  });

  // Why this test matters: two scenarios may each hold a session of the
  // same name. Releasing one must mark and remove only its own entry; a
  // crash after the mark must not make the next load delete the other.
  it('releases only the entry of its own scenario, across a crash', async () => {
    const { appDir, scenario, list, deps } = await world();
    const other = await dir(await dir(appDir, 'scenarios'), 'beach');
    await addSession(scenario, S1);
    await addSession(other, S1);
    const ref2 = { scenarioName: 'beach', sessionName: S1 };
    await list.add({ ...ref1, recordedAt: 5 });
    await list.add({ ...ref2, recordedAt: 6 });
    const crashing = {
      ...deps,
      list: { ...list, remove: () => Promise.reject(new Error('crash')) },
    };
    vi.spyOn(scenario, 'removeEntry').mockRejectedValueOnce(new Error('crash'));

    expect(await releaseUnfinished(ref1, verified, crashing)).toEqual({
      kind: 'refused',
      reason: 'storage-failed',
    });
    expect(await list.list()).toEqual([
      { ...ref2, recordedAt: 6 },
      { ...ref1, recordedAt: 5, released: true },
    ]);

    const found = await loadUnfinished(deps);
    expect(found.entries).toEqual([{ ...ref2, recordedAt: 6 }]);
    await expect(other.getDirectoryHandle(S1)).resolves.toBeDefined();
    await expect(scenario.getDirectoryHandle(S1)).rejects.toThrow();
    expect(await list.list()).toEqual([{ ...ref2, recordedAt: 6 }]);
  });

  // Why this test matters: this page's own folders stay listed (so a
  // failed final save blocks the next Start in the same page), but the one
  // it is recording into right now must never be deleted from under it.
  it('refuses the folder this page is recording into', async () => {
    const { scenario, deps } = await world();
    await addSession(scenario, S1);
    const recording = {
      ...deps,
      isCurrentSession: () => true,
      isRecordingActive: () => true,
    };

    expect(
      await releaseUnfinished(
        ref1,
        { kind: 'accepted-loss', confirmed: true },
        recording
      )
    ).toEqual({ kind: 'refused', reason: 'recording' });
    await expect(scenario.getDirectoryHandle(S1)).resolves.toBeDefined();
  });

  // Why this test matters: the folder of the page's own recording is
  // still open in its storage; its handles are dropped before the delete.
  it('drops the current session handles before deleting it', async () => {
    const { scenario, deps } = await world();
    await addSession(scenario, S1);
    const order: string[] = [];
    const removeEntry = scenario.removeEntry.bind(scenario);
    vi.spyOn(scenario, 'removeEntry').mockImplementation((name: string) => {
      order.push('delete');
      return removeEntry(name);
    });
    const own = {
      ...deps,
      isCurrentSession: () => true,
      resetSessionHandles: () => order.push('reset'),
    };

    await releaseUnfinished(
      ref1,
      { kind: 'accepted-loss', confirmed: true },
      own
    );

    expect(order).toEqual(['reset', 'delete']);
  });
});
