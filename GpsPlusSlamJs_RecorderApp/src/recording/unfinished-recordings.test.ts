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
import { keepZipOnlyEntries } from '../storage/zip-only-entries';
import { completeZip } from './complete-zip';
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
    const zip = new ZipWriter(new BlobWriter('application/zip'));
    await zip.add('qr/a.json', new TextReader('{}'));
    const built = await zip.close();
    const names = async () => {
      const out: string[] = [];
      for await (const name of scenario.keys()) out.push(name);
      return out.sort();
    };

    await keepZipOnlyEntries(appDir, ref1, built);
    expect(await names()).toEqual([S1, `${S1}.zip-only`, 'refPoints']);
    // Not counted as a file of the recording: the release goes ahead.
    expect(await releaseUnfinished(ref1, verified, deps)).toEqual({
      kind: 'released',
    });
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
