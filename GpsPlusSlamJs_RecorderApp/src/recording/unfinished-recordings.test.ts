import { describe, expect, it, vi } from 'vitest';
import {
  BlobReader,
  BlobWriter,
  TextReader,
  TextWriter,
  ZipReader,
  ZipWriter,
} from '@zip.js/zip.js';
import {
  MockOPFSDirectoryHandle,
  MockOPFSFileHandle,
} from 'gps-plus-slam-app-framework/test-utils/browser-mocks';
import {
  earlierTagOr,
  repairSessionFolder,
} from 'gps-plus-slam-app-framework/storage/repair-session-folder';
import { createPendingExportStore } from '../storage/pending-exports';
import type { PickedZipHandles } from '../storage/picked-zip-handles';
import {
  SESSION_LOCK_PREFIX,
  sessionLockKey,
} from '../storage/session-folders';
import {
  keepZipOnlyEntries,
  keptZipOnlyEntries,
} from '../storage/zip-only-entries';
import { completeZip } from './complete-zip';
import type { ZipToCompare } from './rewritten-zip';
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
  session.setStoredContent('session.json', '{"contextTag":"park"}');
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

async function zipWith(entries: Record<string, string>): Promise<Blob> {
  const zip = new ZipWriter(new BlobWriter('application/zip'));
  for (const [path, text] of Object.entries(entries)) {
    await zip.add(path, new TextReader(text));
  }
  return zip.close();
}

async function namesIn(folder: FileSystemDirectoryHandle): Promise<string[]> {
  const out: string[] = [];
  for await (const name of folder.keys()) out.push(name);
  return out.sort();
}

const verified = {
  kind: 'verified-write',
  bytes: 10,
  sizeReadBack: 10,
  filesInZip: 2,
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
    expect(deps.handles.forget).toHaveBeenCalledWith(sessionLockKey(ref1));
  });
});

describe('what the browser kept of the zip', () => {
  // Why this test matters: it holds the places of printed codes and the log
  // of a walk. A deleted recording must leave nothing of itself behind.
  it('goes with the browser copy, and with a folder that is gone', async () => {
    const { appDir, scenario, list, deps } = await world();
    await addSession(scenario, S1);
    const built = await zipWith({ 'qr/a.json': '{}' });
    const names = () => namesIn(scenario);

    await keepZipOnlyEntries(appDir, ref1, built);
    expect(await names()).toEqual([S1, `${S1}.zip-only`, 'refPoints']);
    // Not counted as a file of the recording: the release goes ahead.
    expect(
      await releaseUnfinished(ref1, { ...verified, zip: 'compared' }, deps)
    ).toEqual({ kind: 'released' });
    expect(await names()).toEqual(['refPoints']);

    await addSession(scenario, S2);
    const ref2 = { ...ref1, sessionName: S2 };
    await keepZipOnlyEntries(appDir, ref2, built);
    await list.add({ ...ref2, recordedAt: 5 });
    await scenario.removeEntry(S2, { recursive: true });
    expect(await loadUnfinished(deps)).toEqual({ entries: [], unlisted: [] });
    expect(await names()).toEqual(['refPoints']);
  });
});

describe('an entry whose folder is not found', () => {
  // Why this test matters: one failed look at the storage is no proof. Removed
  // for it, the file beside the folder would take the places of the printed
  // codes with it, and the sign that names and sizes prove nothing.
  it('never costs a folder that is there after all', async () => {
    const { appDir, scenario, list, deps } = await world();
    await addSession(scenario, S1);
    await keepZipOnlyEntries(appDir, ref1, await zipWith({ 'qr/a.json': '1' }));
    await list.add({ ...ref1, recordedAt: 5 });
    vi.spyOn(scenario, 'getDirectoryHandle').mockRejectedValueOnce(
      new DOMException('gone', 'NotFoundError')
    );
    await loadUnfinished(deps);
    expect(await namesIn(scenario)).toEqual([
      S1,
      `${S1}.zip-only`,
      'refPoints',
    ]);
    expect((await loadUnfinished(deps)).unlisted).toMatchObject([ref1]);
  });
});

/** The zip of `S1` as the second write left it, and what was kept for it. */
async function writtenTwice() {
  const w = await world();
  await addSession(w.scenario, S1);
  const entries = {
    'session.json': '{"contextTag":"park"}',
    'actions/000001.json': `{"n":"${S1}"}`,
    'qr/a.json': '{"lat":1}',
  };
  await keepZipOnlyEntries(w.appDir, ref1, await zipWith(entries));
  /** Releases on a match by names and sizes of a zip with `changed`. */
  const release = async (
    changed: Record<string, string | undefined> = {},
    look: Partial<ZipToCompare> = {}
  ) => {
    const all = Object.entries({ ...entries, ...changed });
    const zip = await zipWith(
      Object.fromEntries(all.filter((e): e is [string, string] => !!e[1]))
    );
    return releaseUnfinished(
      ref1,
      {
        kind: 'matched-zip',
        identity: 'same',
        filesChecked: 2,
        filesFound: 2,
        zip: { file: () => Promise.resolve(zip), ...look },
      },
      w.deps
    );
  };
  const left = () => namesIn(w.scenario);
  return { ...w, entries, release, left };
}

/**
 * Why these tests matter: a page that dies in or after the second write leaves
 * a zip nobody read back. Its names and sizes say nothing about its bytes, and
 * the browser copy is then the only thing that can.
 */
describe('the release after a second write into the zip', () => {
  const ALL = [S1, `${S1}.zip-only`, 'refPoints'];

  it('goes ahead when every byte of both is in the zip', async () => {
    const t = await writtenTwice();
    expect(await t.release({ 'photo-positions/1.json': '{}' })).toEqual({
      kind: 'released',
    });
    expect(await t.left()).toEqual(['refPoints']);
  });

  it.each<[string, Record<string, string | undefined>]>([
    [
      'a file of the recording has another byte',
      { 'session.json': '{"contextTag":"pare"}' },
    ],
    [
      'what only the old zip had has another byte',
      { 'qr/a.json': '{"lat":2}' },
    ],
    ['what only the old zip had is missing', { 'qr/a.json': undefined }],
  ])('is refused when %s', async (_what, changed) => {
    const t = await writtenTwice();
    expect(await t.release(changed)).toEqual({
      kind: 'refused',
      reason: 'zip-differs',
    });
    expect(await t.left()).toEqual(ALL);
  });

  // Why this test matters: not found once is no proof that a folder is gone or
  // that nothing was kept. The delete right after would find both.
  it.each<[string, 'getDirectoryHandle' | 'getFileHandle']>([
    ['the folder', 'getDirectoryHandle'],
    ['the file with what only the zip had', 'getFileHandle'],
  ])('is refused though one look did not find %s', async (_what, look) => {
    const t = await writtenTwice();
    const looks = vi
      .spyOn(t.scenario, look)
      .mockRejectedValueOnce(new DOMException('gone', 'NotFoundError'));
    expect(await t.release({ 'qr/a.json': '{"lat":2}' })).toEqual({
      kind: 'refused',
      reason: 'zip-differs',
    });
    expect(looks).toHaveBeenCalled();
    expect(await t.left()).toEqual(ALL);
  });

  it('is refused when the zip cannot be read, or nobody can show it', async () => {
    const t = await writtenTwice();
    expect(
      await t.release({}, { file: () => Promise.reject(new Error('gone')) })
    ).toEqual({ kind: 'refused', reason: 'zip-differs' });
    expect(await releaseUnfinished(ref1, verified, t.deps)).toEqual({
      kind: 'refused',
      reason: 'not-compared',
    });
    expect(await t.left()).toEqual(ALL);
  });

  // Why: a file on a cloud drive can hang. The card must open again.
  it('is refused when it is stopped in a read that never answers', async () => {
    const t = await writtenTwice();
    const stop = new AbortController();
    const steps = vi.fn(() => stop.abort());
    expect(
      await t.release(
        {},
        {
          file: () => new Promise(() => {}),
          signal: stop.signal,
          onStep: steps,
        }
      )
    ).toEqual({ kind: 'refused', reason: 'not-compared' });
    expect(steps).toHaveBeenCalled();
    expect(await t.left()).toEqual(ALL);
  });

  // Why: the page that wrote it has just read it back whole.
  it('needs no second look by the page that compared it', async () => {
    const t = await writtenTwice();
    expect(
      await releaseUnfinished(ref1, { ...verified, zip: 'compared' }, t.deps)
    ).toEqual({ kind: 'released' });
  });

  // Why: the matcher accepts a zip without the bare last marker.
  it('lets the zip miss the end marker the match left out', async () => {
    const t = await writtenTwice();
    const session = (await t.scenario.getDirectoryHandle(
      S1
    )) as MockOPFSDirectoryHandle;
    (await dir(session, 'actions')).setStoredContent(
      '000002.json',
      JSON.stringify({ type: 'recording/endSession' })
    );
    const zip = await zipWith(t.entries);
    const proof = {
      kind: 'matched-zip',
      identity: 'same',
      filesChecked: 3,
      filesFound: 2,
      endMarkerOnly: true,
      zip: { file: () => Promise.resolve(zip) },
    } as const;
    expect(await releaseUnfinished(ref1, proof, t.deps)).toEqual({
      kind: 'released',
    });
  });

  // Why: only a loss the person accepts may go ahead without proof.
  it('leaves an accepted loss as it is', async () => {
    const t = await writtenTwice();
    expect(
      await releaseUnfinished(
        ref1,
        { kind: 'accepted-loss', confirmed: true },
        t.deps
      )
    ).toEqual({ kind: 'released' });
    expect(await t.left()).toEqual(['refPoints']);
  });

  // Why: the completed zip lacks the places of the codes and the log, and
  // nobody can tell. The release would delete the last trace of them.
  it('is refused after a completion that could not read what was kept', async () => {
    const t = await writtenTwice();
    t.scenario.setStoredContent(`${S1}.zip-only`, new ArrayBuffer(0));
    const kept = await keptZipOnlyEntries(t.appDir, ref1);
    expect(kept).toEqual({ kind: 'unreadable' });
    const folder = new MockOPFSDirectoryHandle('downloads');
    folder.setStoredContent('new.zip', new ArrayBuffer(0));
    const outcome = await completeZip('new-file', {
      sessionHandle: await t.scenario.getDirectoryHandle(S1),
      storedHandle: null,
      suggestedName: 'new.zip',
      contributors: [],
      zipOnly: [],
      win: {
        showSaveFilePicker: async () => folder.getFileHandle('new.zip'),
      },
    });
    if (outcome.kind !== 'written') throw new Error(outcome.kind);
    // The recording itself is safe in the new file.
    expect(outcome.verified).toBe(true);
    expect(
      await releaseUnfinished(
        ref1,
        {
          kind: 'verified-write',
          bytes: outcome.bytes,
          sizeReadBack: outcome.sizeReadBack,
          filesInZip: outcome.filesInZip,
          zip: { file: () => outcome.handle.getFile() },
        },
        t.deps
      )
    ).toEqual({ kind: 'refused', reason: 'zip-only-unreadable' });
    expect(await t.left()).toEqual(ALL);
  });
});

/** A match of all files of `S1` by names and sizes. */
const matched = {
  kind: 'matched-zip',
  identity: 'same',
  filesChecked: 2,
  filesFound: 2,
} as const;

describe('the release of a recording with nothing kept beside it', () => {
  // Why this test matters: that is every recording without exact positions. A
  // look at all of its zip would cost minutes and could refuse the release.
  it('never opens the zip that matched', async () => {
    const { scenario, deps } = await world();
    await addSession(scenario, S1);
    const file = vi.fn<ZipToCompare['file']>();
    expect(
      await releaseUnfinished(ref1, { ...matched, zip: { file } }, deps)
    ).toEqual({ kind: 'released' });
    expect(file).not.toHaveBeenCalled();
  });

  // Why this test matters: a storage that did not answer says nothing about
  // the zip. Told that files can no longer be read, a person would accept a
  // loss that is none.
  it('is refused by the storage when the look for kept files fails', async () => {
    const { scenario, deps } = await world();
    await addSession(scenario, S1);
    vi.spyOn(scenario, 'getFileHandle').mockRejectedValueOnce(
      new DOMException('busy', 'InvalidStateError')
    );
    expect(await releaseUnfinished(ref1, matched, deps)).toEqual({
      kind: 'refused',
      reason: 'storage-failed',
    });
    expect(await namesIn(scenario)).toEqual([S1, 'refPoints']);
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
    expect(deps.handles.forget).toHaveBeenCalledWith(sessionLockKey(ref1));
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
  // unknown recording; the next load finishes the release. The outcome
  // says the release was cut after its mark, not that it was refused.
  it('finishes a release a crash cut between delete and entry removal', async () => {
    const { scenario, list, deps } = await world();
    await addSession(scenario, S1);
    await list.add({ ...ref1, recordedAt: 5 });
    const crashing = {
      ...deps,
      list: { ...list, remove: () => Promise.reject(new Error('crash')) },
    };

    expect(await releaseUnfinished(ref1, verified, crashing)).toEqual({
      kind: 'interrupted',
    });
    expect((await list.list())[0]?.released).toBe(true);

    expect(await loadUnfinished(deps)).toEqual({ entries: [], unlisted: [] });
    expect(await list.list()).toEqual([]);
  });

  // Why this test matters: a failure before the mark deletes nothing, so
  // it is a refusal and the folder and its entry stay as they were; only a
  // failure after the mark may have removed part of the folder.
  it('refuses with storage-failed when the mark fails, deleting nothing', async () => {
    const { scenario, list, deps } = await world();
    await addSession(scenario, S1);
    await list.add({ ...ref1, recordedAt: 5 });
    const failing = {
      ...deps,
      list: {
        ...list,
        markReleased: () => Promise.reject(new Error('not saved')),
      },
    };

    expect(await releaseUnfinished(ref1, verified, failing)).toEqual({
      kind: 'refused',
      reason: 'storage-failed',
    });
    expect(await list.list()).toEqual([{ ...ref1, recordedAt: 5 }]);
    await expect(scenario.getDirectoryHandle(S1)).resolves.toBeDefined();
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
      kind: 'interrupted',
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
    vi.spyOn(scenario, 'removeEntry').mockImplementation((name, options) => {
      order.push('delete');
      return removeEntry(name, options);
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

  // Why this test matters: a zip without session.json is refused by the
  // Tour Viewer, so a verified write of such a folder must not delete the
  // only copy that could still be repaired.
  it('refuses a verified release of a folder without session.json', async () => {
    const { scenario, deps } = await world();
    const session = await addSession(scenario, S1);
    await session.removeEntry('session.json');

    expect(
      await releaseUnfinished(ref1, { ...verified, filesInZip: 1 }, deps)
    ).toEqual({ kind: 'refused', reason: 'no-metadata' });
    await expect(scenario.getDirectoryHandle(S1)).resolves.toBeDefined();
  });

  // Why this test matters: matched-zip releases delete browser copies without
  // rewriting a zip; proven() must accept only identity 'same' with equal,
  // positive file counts, and all standard refusals (grown, no-metadata,
  // locked, recording) must apply just as they do to a verified write.
  it('enforces matched-zip proof and all refusals before deleting', async () => {
    const { scenario, held, deps } = await world();
    const session = await addSession(scenario, S1);
    const good = {
      kind: 'matched-zip',
      identity: 'same',
      filesChecked: 2,
      filesFound: 2,
    } as const;

    expect(
      await releaseUnfinished(ref1, { ...good, identity: 'other' }, deps)
    ).toEqual({ kind: 'refused', reason: 'unproven' });
    expect(
      await releaseUnfinished(ref1, { ...good, identity: 'unknown' }, deps)
    ).toEqual({ kind: 'refused', reason: 'unproven' });
    expect(
      await releaseUnfinished(ref1, { ...good, filesFound: 1 }, deps)
    ).toEqual({ kind: 'refused', reason: 'unproven' });
    expect(
      await releaseUnfinished(
        ref1,
        { ...good, filesChecked: 0, filesFound: 0 },
        deps
      )
    ).toEqual({ kind: 'refused', reason: 'unproven' });
    expect(
      await releaseUnfinished(
        ref1,
        { ...good, filesChecked: 1, filesFound: 1 },
        deps
      )
    ).toEqual({ kind: 'refused', reason: 'grown' });

    held.add(`scenarios/park/${S1}`);
    expect(await releaseUnfinished(ref1, good, deps)).toEqual({
      kind: 'refused',
      reason: 'locked',
    });
    held.delete(`scenarios/park/${S1}`);

    expect(
      await releaseUnfinished(ref1, good, {
        ...deps,
        isCurrentSession: () => true,
        isRecordingActive: () => true,
      })
    ).toEqual({ kind: 'refused', reason: 'recording' });

    await session.removeEntry('session.json');
    expect(
      await releaseUnfinished(
        ref1,
        { ...good, filesChecked: 1, filesFound: 1 },
        deps
      )
    ).toEqual({ kind: 'refused', reason: 'no-metadata' });

    session.setStoredContent('session.json', '{"contextTag":"park"}');
    expect(await releaseUnfinished(ref1, good, deps)).toEqual({
      kind: 'released',
    });
    await expect(scenario.getDirectoryHandle(S1)).rejects.toThrow();
  });

  // Why this test matters: a page that ended while it wrote leaves the
  // browser's unfinished file behind. No zip holds it, so counting it here
  // refused a complete zip as "grown" on every scan.
  it('releases a folder whose only extra file is an unfinished write', async () => {
    const { scenario, deps } = await world();
    const session = await addSession(scenario, S1);
    const zip = {
      kind: 'matched-zip',
      identity: 'same',
      filesChecked: 2,
      filesFound: 2,
    } as const;

    session.setStoredContent('note.json', '{}');
    expect(await releaseUnfinished(ref1, zip, deps)).toEqual({
      kind: 'refused',
      reason: 'grown',
    });
    await session.removeEntry('note.json');
    session.setStoredContent('note.json.crswap', '{}');
    expect(await releaseUnfinished(ref1, zip, deps)).toEqual({
      kind: 'released',
    });
  });

  // Why this test matters: endMarkerOnly permits releasing when filesFound is
  // filesChecked - 1 ONLY if the folder's highest-numbered action is the bare
  // recording/endSession marker; it must never excuse missing two files,
  // missing endMarkerOnly, or a folder whose last action is any other file.
  it('accepts matched-zip with endMarkerOnly only when the highest action is a bare endSession marker', async () => {
    const { scenario, deps } = await world();
    const session = await dir(scenario, S1);
    session.setStoredContent('session.json', '{"contextTag":"park"}');
    const actions = await dir(session, 'actions');
    actions.setStoredContent(
      '000001.json',
      '{"type":"recording/startSession"}'
    );
    actions.setStoredContent('000002.json', '{"type":"gps/recordGpsEvent"}');

    // Without endMarkerOnly, filesFound === filesChecked - 1 is refused.
    expect(
      await releaseUnfinished(
        ref1,
        {
          kind: 'matched-zip',
          identity: 'same',
          filesChecked: 3,
          filesFound: 2,
        },
        deps
      )
    ).toEqual({ kind: 'refused', reason: 'unproven' });

    // With endMarkerOnly: true, a non-endSession last action is still refused.
    expect(
      await releaseUnfinished(
        ref1,
        {
          kind: 'matched-zip',
          identity: 'same',
          filesChecked: 3,
          filesFound: 2,
          endMarkerOnly: true,
        },
        deps
      )
    ).toEqual({ kind: 'refused', reason: 'unproven' });

    // Even with a bare endSession last action, missing 2 files is refused.
    actions.setStoredContent('000003.json', '{"type":"recording/endSession"}');
    expect(
      await releaseUnfinished(
        ref1,
        {
          kind: 'matched-zip',
          identity: 'same',
          filesChecked: 4,
          filesFound: 2,
          endMarkerOnly: true,
        },
        deps
      )
    ).toEqual({ kind: 'refused', reason: 'unproven' });

    // Missing an endSession with extra keys is refused.
    actions.setStoredContent(
      '000003.json',
      '{"type":"recording/endSession","extra":1}'
    );
    expect(
      await releaseUnfinished(
        ref1,
        {
          kind: 'matched-zip',
          identity: 'same',
          filesChecked: 4,
          filesFound: 3,
          endMarkerOnly: true,
        },
        deps
      )
    ).toEqual({ kind: 'refused', reason: 'unproven' });

    // With a bare endSession as the highest action and 1 file missing: released.
    actions.setStoredContent('000003.json', '{"type":"recording/endSession"}');
    expect(
      await releaseUnfinished(
        ref1,
        {
          kind: 'matched-zip',
          identity: 'same',
          filesChecked: 4,
          filesFound: 3,
          endMarkerOnly: true,
        },
        deps
      )
    ).toEqual({ kind: 'released' });
    await expect(scenario.getDirectoryHandle(S1)).rejects.toThrow();
  });
});

/** The text of every file entry in a zip. */
async function zipTexts(blob: Blob): Promise<Map<string, string>> {
  const reader = new ZipReader(new BlobReader(blob));
  const out = new Map<string, string>();
  for (const entry of await reader.getEntries()) {
    if (!entry.directory) {
      out.set(entry.filename, await entry.getData(new TextWriter()));
    }
  }
  await reader.close();
  return out;
}

describe('completing a killed recording', () => {
  // Why this test matters: a tab killed while recording leaves no
  // session.json and an empty action file. Completing it must rebuild the
  // metadata and drop the empty file before the zip is built, so the zip
  // reads in the Tour Viewer, and the proof of that write must still
  // release the browser copy.
  it('zips a rebuilt session.json and still releases', async () => {
    const { scenario, deps } = await world();
    const session = await dir(scenario, S1);
    const actions = await dir(session, 'actions');
    actions.setStoredContent(
      '000001.json',
      '{"type":"gpsData/recordGpsEvent","payload":{"latitude":1,"longitude":2,"timestamp":1767348000000}}'
    );
    actions.setStoredContent('000002.json', '');
    const downloads = new MockOPFSDirectoryHandle('downloads');
    const picked = new MockOPFSFileHandle(`${S1}.zip`, downloads, `${S1}.zip`);

    const outcome = await completeZip('new-file', {
      sessionHandle: session,
      storedHandle: null,
      suggestedName: `${S1}.zip`,
      contributors: [],
      prepare: () =>
        repairSessionFolder(session, {
          sessionName: ref1.sessionName,
          environment: {
            userAgent: 'test-agent',
            pageUrl: 'https://example.test/recorder/',
          },
          chooseTag: earlierTagOr(ref1.scenarioName),
          rebuild: 'when-missing',
        }),
      win: { showSaveFilePicker: () => Promise.resolve(picked) },
    });

    if (outcome.kind !== 'written') throw new Error(outcome.kind);
    expect(outcome.verified).toBe(true);
    const texts = await zipTexts(await picked.getFile());
    const record = JSON.parse(texts.get('session.json') ?? 'null') as {
      contextTag: string;
      startedAt: string;
    };
    expect(record.contextTag).toBe('park');
    expect(record.startedAt).toBe('2026-01-02T10:00:00.000Z');
    expect(texts.has('actions/000002.json')).toBe(false);

    expect(
      await releaseUnfinished(
        ref1,
        {
          kind: 'verified-write',
          bytes: outcome.bytes,
          sizeReadBack: outcome.sizeReadBack,
          filesInZip: outcome.filesInZip,
        },
        deps
      )
    ).toEqual({ kind: 'released' });
  });
});
