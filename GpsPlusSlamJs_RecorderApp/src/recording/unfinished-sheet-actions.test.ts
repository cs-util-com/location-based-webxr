import { configureStore } from '@reduxjs/toolkit';
import { describe, expect, it, vi } from 'vitest';
import {
  cardStatsFound,
  selectSpaceShortfall,
  selectUnfinishedSheet,
  unfinishedSheetReducer,
} from '../state/unfinished-sheet-slice';
import {
  bytesToRewrite,
  PLANNED_RECORDING_MINUTES,
  RECORDING_BYTES_PER_MINUTE,
} from '../storage/storage-space';
import type { CompleteOutcome } from './complete-zip';
import {
  createUnfinishedSheetActions,
  LOAD_TIMEOUT_MS,
  RECALL_TIMEOUT_MS,
  ZIP_UNCHANGED,
  type UnfinishedSheetDeps,
} from './unfinished-sheet-actions';
import type { ReleaseOutcome } from './unfinished-recordings';

const A = { scenarioName: 'park', sessionName: 'recording-1000' };
const B = { scenarioName: 'park', sessionName: 'recording-2000' };
const keyA = 'scenarios/park/recording-1000';
const keyB = 'scenarios/park/recording-2000';
const folder = {} as FileSystemDirectoryHandle;
const storedHandle = { name: 'a.zip' } as never;

function written(over: Partial<CompleteOutcome> = {}): CompleteOutcome {
  return {
    kind: 'written',
    handle: {} as FileSystemFileHandle,
    fileName: 'a.zip',
    bytes: 100,
    sizeReadBack: 100,
    filesInZip: 7,
    verified: true,
    carriedOver: true,
    ...over,
  } as CompleteOutcome;
}

function setup(over: Partial<UnfinishedSheetDeps> = {}) {
  const store = configureStore({
    reducer: { unfinishedSheet: unfinishedSheetReducer },
  });
  const deps: UnfinishedSheetDeps = {
    getStore: () => store,
    load: vi.fn(() =>
      Promise.resolve({
        entries: [{ ...A, recordedAt: 5000, fileName: 'a.zip' }],
        unlisted: [{ ...B, recordedAt: 2000 }],
      })
    ),
    release: vi.fn((): Promise<ReleaseOutcome> =>
      Promise.resolve({ kind: 'released' })
    ),
    complete: vi.fn(() => Promise.resolve(written())),
    openRecording: vi.fn(() =>
      Promise.resolve({ session: folder, scenario: null })
    ),
    prepare: vi.fn(() => Promise.resolve()),
    countFolder: vi.fn(() => Promise.resolve({ images: 3, bytes: 50 })),
    contributors: () => [],
    recallHandle: vi.fn(() => Promise.resolve(storedHandle)),
    estimate: vi.fn(() => Promise.resolve({ quota: 1e12, usage: 0 })),
    win: {},
    ...over,
  };
  const actions = createUnfinishedSheetActions(deps);
  const sheet = () => selectUnfinishedSheet(store.getState());
  const card = (key: string) => sheet().cards.find((c) => c.key === key);
  return { store, deps, actions, sheet, card };
}

describe('unfinished sheet actions', () => {
  // Why this test matters: the sheet must show listed and unlisted
  // recordings, then their counts, and a failed load must block, not hide.
  it('loads, counts, and fails closed', async () => {
    const t = setup();
    await t.actions.refresh();
    expect(t.sheet().cards.map((c) => [c.key, c.listed, c.stats])).toEqual([
      [keyA, true, { images: 3, bytes: 50 }],
      [keyB, false, { images: 3, bytes: 50 }],
    ]);
    expect(selectSpaceShortfall(t.sheet())).toBeNull();
    const failing = setup({
      load: vi.fn(() => Promise.reject(new Error('opfs'))),
    });
    await failing.actions.refresh();
    expect(failing.sheet().loadFailed).toBe(true);
  });

  // Why this test matters: the free-space warning asks for room to rewrite
  // the largest zip still to come. Once that card is completed, its size
  // must no longer count, or the warning demands room nothing will use.
  it('drops a completed card from the space check', async () => {
    const room =
      RECORDING_BYTES_PER_MINUTE * PLANNED_RECORDING_MINUTES +
      bytesToRewrite(50) +
      1000;
    const t = setup({
      countFolder: vi
        .fn()
        .mockResolvedValueOnce({ images: 3, bytes: 1e9 })
        .mockResolvedValueOnce({ images: 3, bytes: 50 }),
      estimate: vi.fn(() => Promise.resolve({ quota: room, usage: 0 })),
    });
    await t.actions.refresh();
    expect(selectSpaceShortfall(t.sheet())).not.toBeNull();
    await t.actions.complete(keyA, 'same-file');
    expect(t.card(keyA)?.phase).toBe('done');
    expect(selectSpaceShortfall(t.sheet())).toBeNull();
  });

  // Why this test matters: a complete zip in the same file deletes the
  // browser copy only with the write's own proof, and says so.
  it('completes the same file and releases with its proof', async () => {
    const t = setup();
    await t.actions.refresh();
    await t.actions.complete(keyA, 'same-file');
    expect(t.deps.complete).toHaveBeenCalledWith(
      'same-file',
      expect.objectContaining({
        storedHandle,
        suggestedName: 'a.zip',
        sessionHandle: folder,
      })
    );
    // The folder is made whole inside the completion, before its build.
    await vi.mocked(t.deps.complete).mock.calls[0]?.[1].prepare?.();
    expect(t.deps.prepare).toHaveBeenCalledWith(folder, A);
    expect(t.deps.release).toHaveBeenCalledWith(A, expect.anything());
    expect(vi.mocked(t.deps.release).mock.calls[0]?.[1]).toEqual({
      kind: 'verified-write',
      bytes: 100,
      sizeReadBack: 100,
      filesInZip: 7,
    });
    expect(t.card(keyA)).toMatchObject({
      phase: 'done',
      notice: {
        kind: 'ok',
        text: 'Zip complete: a.zip, with all 3 images. Browser copy deleted.',
      },
    });
  });

  // Why this test matters: every attempt that wrote nothing must leave the
  // card open, delete nothing, and say the zip on the phone is unchanged.
  it.each<[CompleteOutcome, string]>([
    [{ kind: 'cancelled' }, 'nothing was written'],
    [{ kind: 'unavailable' }, 'cannot open a file picker'],
    [{ kind: 'wrong-file', fileName: 'b.zip' }, 'another recording'],
    [{ kind: 'unreadable-file', fileName: 'a.zip' }, 'does not read as a zip'],
    [{ kind: 'failed', message: 'disk full' }, 'disk full'],
  ])('keeps the card open after %o', async (outcome, words) => {
    const t = setup({ complete: vi.fn(() => Promise.resolve(outcome)) });
    await t.actions.refresh();
    await t.actions.complete(keyA, 'same-file');
    expect(t.deps.release).not.toHaveBeenCalled();
    expect(t.card(keyA)?.phase).toBe('open');
    expect(t.card(keyA)?.notice?.text).toContain(words);
    expect(t.card(keyA)?.notice?.text).toContain(ZIP_UNCHANGED);
  });

  // Why this test matters: when the session's first action cannot be read,
  // the recorder cannot verify any existing zip; the card must say so and
  // point to saving a new file or accepting the loss instead of offering a
  // retry that will fail the same way.
  it('explains unknown-identity and disables same-file retry', async () => {
    const t = setup({
      complete: vi.fn(() =>
        Promise.resolve({
          kind: 'unknown-identity' as const,
          fileName: 'a.zip',
        })
      ),
    });
    await t.actions.refresh();
    await t.actions.complete(keyA, 'same-file');
    expect(t.deps.release).not.toHaveBeenCalled();
    expect(t.card(keyA)?.phase).toBe('open');
    expect(t.card(keyA)?.notice?.text).toContain(
      'cannot tell whether a.zip is this recording'
    );
    expect(t.card(keyA)?.notice?.text).toContain(ZIP_UNCHANGED);
    expect(t.card(keyA)?.notice?.noRetry).toBe(true);
  });

  // Why this test matters: a write that did not read back, a refused
  // release and a thrown error must all keep the browser copy and the card.
  it('keeps the card when the proof or the release fails', async () => {
    const unverified = setup({
      complete: vi.fn(() => Promise.resolve(written({ verified: false }))),
    });
    await unverified.actions.refresh();
    await unverified.actions.complete(keyA, 'same-file');
    expect(unverified.deps.release).not.toHaveBeenCalled();
    expect(unverified.card(keyA)?.notice?.text).toContain(
      'still in browser storage'
    );

    const refused = setup({
      release: vi.fn((): Promise<ReleaseOutcome> =>
        Promise.resolve({ kind: 'refused', reason: 'grown' })
      ),
    });
    await refused.actions.refresh();
    await refused.actions.complete(keyA, 'same-file');
    expect(refused.card(keyA)).toMatchObject({ phase: 'open' });
    expect(refused.card(keyA)?.notice?.text).toContain('gained files');

    const thrown = setup({
      complete: vi.fn(() => Promise.reject(new Error('boom'))),
    });
    await thrown.actions.refresh();
    await thrown.actions.complete(keyA, 'new-file');
    expect(thrown.card(keyA)?.phase).toBe('open');
    expect(thrown.card(keyA)?.notice?.text).toContain(ZIP_UNCHANGED);
  });

  // Why this test matters: a new file reads the kept zip for its
  // carry-over; when nothing was carried, the old zip still holds the QR,
  // point and log files, so the notice must say to keep both.
  it('saves a new file and says when to keep the old zip', async () => {
    const t = setup({
      complete: vi.fn(() =>
        Promise.resolve(written({ fileName: 'a (1).zip' }))
      ),
    });
    await t.actions.refresh();
    await t.actions.complete(keyA, 'new-file');
    // Never the old name: overwriting it would truncate the old zip
    // before the carry-over reads it.
    expect(t.deps.complete).toHaveBeenCalledWith(
      'new-file',
      expect.objectContaining({ storedHandle, suggestedName: 'a-complete.zip' })
    );
    expect(t.card(keyA)?.notice?.text).toBe(
      'Complete zip saved as a (1).zip. The incomplete a.zip is still next to it: copy the new one off the phone. Browser copy deleted.'
    );

    const alone = setup({
      complete: vi.fn(() =>
        Promise.resolve(written({ fileName: 'a (1).zip', carriedOver: false }))
      ),
    });
    await alone.actions.refresh();
    await alone.actions.complete(keyA, 'new-file');
    expect(alone.card(keyA)?.notice?.text).toBe(
      'Complete zip saved as a (1).zip. Keep both: the old a.zip also holds the QR, point and log files the new one lacks. Browser copy deleted.'
    );

    // A status-unknown recording has no known zip, maybe none at all.
    await alone.actions.complete(keyB, 'new-file');
    expect(alone.card(keyB)?.notice?.text).toBe(
      'Complete zip saved as a (1).zip. If you still have the old zip, keep it too: it holds the QR, point and log files the new one lacks. Browser copy deleted.'
    );
  });

  // Why this test matters: the save dialog lets the user pick the old zip
  // itself. The write truncates it first, so nothing is carried over and
  // the old zip is gone: "Keep both" would point at a file that no longer
  // holds the QR, point and log files.
  it('says the old zip was replaced when the new file overwrote it', async () => {
    const t = setup({
      complete: vi.fn(() =>
        Promise.resolve(written({ fileName: 'a.zip', carriedOver: false }))
      ),
    });
    await t.actions.refresh();
    await t.actions.complete(keyA, 'new-file');
    expect(t.card(keyA)?.notice?.text).toBe(
      'Complete zip saved as a.zip, over the old a.zip: its QR, point and log files are gone. Browser copy deleted.'
    );
  });

  // Why this test matters: a release refused for a missing session.json
  // is final when the folder name holds no start time to rebuild it from;
  // "Try again" would send the user round in circles.
  it('points to Accept loss when session.json can never be rebuilt', async () => {
    const refused = vi.fn((): Promise<ReleaseOutcome> =>
      Promise.resolve({ kind: 'refused', reason: 'no-metadata' })
    );
    const t = setup({ release: refused });
    await t.actions.refresh();
    await t.actions.complete(keyA, 'same-file');
    expect(t.card(keyA)?.notice?.text).toContain('use Accept loss');
    expect(t.card(keyA)?.notice?.text).not.toContain('Try again');

    const named = {
      scenarioName: 'park',
      sessionName: 'recording-2026-01-02_10-00-00utc',
    };
    const r = setup({
      release: refused,
      load: vi.fn(() =>
        Promise.resolve({
          entries: [{ ...named, recordedAt: 1, fileName: 'n.zip' }],
          unlisted: [],
        })
      ),
    });
    await r.actions.refresh();
    const key = `scenarios/park/${named.sessionName}`;
    await r.actions.complete(key, 'same-file');
    expect(r.card(key)?.notice?.text).toContain('Try again');
  });

  // Why this test matters: the picker needs the click's user activation,
  // which a slow IndexedDB read can outlast; the kept handle is recalled
  // when the guide opens and reused by the click, even while it is still
  // being read.
  it('recalls the kept handle when the guide opens', async () => {
    const t = setup();
    await t.actions.refresh();
    t.actions.openGuide(keyA);
    expect(t.deps.recallHandle).toHaveBeenCalledWith(keyA);
    await t.actions.complete(keyA, 'same-file');
    expect(t.deps.recallHandle).toHaveBeenCalledTimes(1);
  });

  // Why this test matters: openGuide starts pre-reading the kept handle
  // without awaiting it; if recallHandle rejects, a missing .catch turns
  // that into an unhandled promise rejection.
  it('handles a rejecting recallHandle in openGuide without an unhandled rejection', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);
    try {
      const t = setup({
        recallHandle: vi.fn(() => Promise.reject(new Error('idb failed'))),
      });
      await t.actions.refresh();
      t.actions.openGuide(keyA);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(t.sheet().dialog).toEqual({ kind: 'guide', key: keyA });
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  // Why this test matters: IndexedDB can stall. A completion, "Save as a
  // new file" included, must go on without the kept handle after a short
  // wait; each attempt waits its own short time on a read still running.
  it.each(['same-file', 'new-file'] as const)(
    'goes on without a kept handle that does not come (%s)',
    async (target) => {
      vi.useFakeTimers();
      try {
        const t = setup({
          recallHandle: vi.fn(() => new Promise<never>(() => {})),
        });
        await t.actions.refresh();
        t.actions.openGuide(keyA);
        const done = t.actions.complete(keyA, target);
        await vi.advanceTimersByTimeAsync(RECALL_TIMEOUT_MS);
        await done;
        expect(t.deps.complete).toHaveBeenCalledWith(
          target,
          expect.objectContaining({ storedHandle: null })
        );
      } finally {
        vi.useRealTimers();
      }
    }
  );

  // Why this test matters: "Complete all" is a queue of single picks,
  // smallest first, each one guided; leaving the guide stops it.
  it('runs Complete all smallest first, one guided pick at a time', async () => {
    const t = setup();
    await t.actions.refresh();
    t.store.dispatch(cardStatsFound({ key: keyA, images: 9, bytes: 900 }));
    t.actions.completeAll();
    expect(t.sheet().dialog).toEqual({ kind: 'guide', key: keyB });
    await t.actions.complete(keyB, 'same-file');
    expect(t.sheet().dialog).toEqual({ kind: 'guide', key: keyA });
    t.actions.closeGuide();
    expect(t.sheet().dialog).toBeNull();
    expect(t.sheet().queue).toBeNull();
    expect(t.sheet().queueStop).toEqual({ at: null });
  });

  // Why this test matters: while the releases of a confirmed loss run,
  // each card shows it is deleting and a second confirm does nothing.
  it('marks the cards deleting and ignores a second confirm', async () => {
    let answer: (o: ReleaseOutcome) => void = () => undefined;
    const t = setup({
      release: vi.fn(
        () => new Promise<ReleaseOutcome>((resolve) => (answer = resolve))
      ),
    });
    await t.actions.refresh();
    t.actions.askLoss([keyA]);
    const first = t.actions.confirmLoss();
    expect(t.card(keyA)?.phase).toBe('deleting');
    await t.actions.confirmLoss();
    t.actions.askLoss([keyB]);
    expect(t.sheet().dialog).toBeNull();
    answer({ kind: 'released' });
    await first;
    expect(t.deps.release).toHaveBeenCalledTimes(1);
    expect(t.card(keyA)?.phase).toBe('lost');
  });

  // Why this test matters: a load that never answers must not leave Enter
  // AR waiting forever; after the limit the sheet offers its retry.
  it('fails a load that does not answer in time', async () => {
    vi.useFakeTimers();
    try {
      const t = setup({ load: vi.fn(() => new Promise<never>(() => {})) });
      const done = t.actions.refresh();
      expect(t.sheet().checking).toBe(true);
      await vi.advanceTimersByTimeAsync(LOAD_TIMEOUT_MS);
      await done;
      expect(t.sheet()).toMatchObject({ loadFailed: true, checking: false });
    } finally {
      vi.useRealTimers();
    }
  });

  // Why this test matters: a card whose folder is already gone (Stop's own
  // release, a moment before) must not stay as a dead card; a fresh load
  // drops it.
  it('reloads when a recording can no longer be opened', async () => {
    const t = setup({ openRecording: vi.fn(() => Promise.resolve(null)) });
    await t.actions.refresh();
    vi.mocked(t.deps.load).mockResolvedValue({ entries: [], unlisted: [] });
    await t.actions.complete(keyA, 'same-file');
    expect(t.deps.load).toHaveBeenCalledTimes(2);
    expect(t.card(keyA)).toBeUndefined();
  });

  // Why this test matters: a loss is only taken after the confirm, with
  // the accepted-loss proof, and a failed delete keeps the card open.
  it('accepts a loss only on confirm', async () => {
    const t = setup({
      release: vi
        .fn<UnfinishedSheetDeps['release']>()
        .mockResolvedValueOnce({ kind: 'released' })
        .mockResolvedValueOnce({ kind: 'refused', reason: 'locked' }),
    });
    await t.actions.refresh();
    t.actions.askLoss([]);
    expect(t.sheet().dialog).toEqual({ kind: 'loss', keys: [keyA, keyB] });
    expect(t.deps.release).not.toHaveBeenCalled();
    await t.actions.confirmLoss();
    expect(vi.mocked(t.deps.release).mock.calls[0]?.[1]).toEqual({
      kind: 'accepted-loss',
      confirmed: true,
    });
    expect(t.card(keyA)?.phase).toBe('lost');
    expect(t.card(keyB)?.phase).toBe('open');
    expect(t.card(keyB)?.notice?.text).toContain('another tab');
    await t.actions.confirmLoss();
    expect(t.deps.release).toHaveBeenCalledTimes(2);
  });

  // Why this test matters: matching must be read-only (never releasing before
  // confirmation), must keep multi-file handles for Complete's permission
  // request, must never keep a directory-picked handle as writable, and must
  // release complete cards only after confirmFreeComplete using the
  // matched-zip proof.
  it('matches zips read-only, frees complete copies only on confirm, and reuses multi-file handles', async () => {
    const { BlobWriter, TextReader, ZipWriter } =
      await import('@zip.js/zip.js');
    const { MockOPFSDirectoryHandle, MockOPFSFileHandle } =
      await import('gps-plus-slam-app-framework/test-utils/browser-mocks');

    const makeZip = async (entries: Record<string, string>) => {
      const w = new ZipWriter(new BlobWriter('application/zip'), { level: 0 });
      for (const [p, txt] of Object.entries(entries)) {
        await w.add(p, new TextReader(txt));
      }
      return new Uint8Array(await (await w.close()).arrayBuffer());
    };

    const sessionA = new MockOPFSDirectoryHandle('recording-1000');
    sessionA.setStoredContent('session.json', '{"contextTag":"park"}');
    (
      (await sessionA.getDirectoryHandle('actions', {
        create: true,
      })) as InstanceType<typeof MockOPFSDirectoryHandle>
    ).setStoredContent('000001.json', '{"id":"A"}');

    const sessionB = new MockOPFSDirectoryHandle('recording-2000');
    sessionB.setStoredContent('session.json', '{"contextTag":"park"}');
    (
      (await sessionB.getDirectoryHandle('actions', {
        create: true,
      })) as InstanceType<typeof MockOPFSDirectoryHandle>
    ).setStoredContent('000001.json', '{"id":"B"}');
    (
      (await sessionB.getDirectoryHandle('images', {
        create: true,
      })) as InstanceType<typeof MockOPFSDirectoryHandle>
    ).setStoredContent('frame-000001.jpg', 'img');

    const zipA = await makeZip({
      'session.json': '{"contextTag":"park"}',
      'actions/000001.json': '{"id":"A"}',
    });
    const zipBPartial = await makeZip({
      'session.json': '{"contextTag":"park"}',
      'actions/000001.json': '{"id":"B"}',
    });

    const downloads = new MockOPFSDirectoryHandle('Download');
    downloads.setStoredContent('found-a.zip', zipA.slice().buffer);
    downloads.setStoredContent('found-b.zip', zipBPartial.slice().buffer);
    const handleA = Object.assign(
      new MockOPFSFileHandle('found-a.zip', downloads, 'found-a.zip'),
      { requestPermission: vi.fn(() => Promise.resolve('granted' as const)) }
    );
    const handleB = Object.assign(
      new MockOPFSFileHandle('found-b.zip', downloads, 'found-b.zip'),
      { requestPermission: vi.fn(() => Promise.resolve('granted' as const)) }
    );

    const t = setup({
      openRecording: vi.fn((ref: { sessionName: string }) =>
        Promise.resolve({
          session: ref.sessionName === A.sessionName ? sessionA : sessionB,
          scenario: null,
        })
      ),
      recallHandle: vi.fn(() => Promise.resolve(null)),
      win: {
        showOpenFilePicker: vi.fn(() => Promise.resolve([handleA, handleB])),
      },
    });
    await t.actions.refresh();
    await t.actions.matchFiles();

    // Matching is read-only: nothing released before confirm.
    expect(t.deps.release).not.toHaveBeenCalled();
    expect(t.card(keyA)?.zipMatch).toMatchObject({
      status: 'complete',
      fileName: 'found-a.zip',
      filesChecked: 2,
      filesFound: 2,
    });
    expect(t.card(keyB)?.zipMatch).toMatchObject({
      status: 'incomplete',
      fileName: 'found-b.zip',
      missingImages: 1,
      missingOther: 0,
    });

    // Complete on the multi-file matched card passes handleB as storedHandle
    // and suggests its real matched filename.
    await t.actions.complete(keyB, 'same-file');
    expect(t.deps.complete).toHaveBeenCalledWith(
      'same-file',
      expect.objectContaining({
        storedHandle: handleB,
        suggestedName: 'found-b.zip',
      })
    );

    // Free complete requires confirm dialog and releases with matched-zip proof.
    t.actions.askFreeComplete();
    expect(t.sheet().dialog).toEqual({ kind: 'free-complete', keys: [keyA] });
    expect(t.deps.release).toHaveBeenCalledTimes(1); // only keyB from complete
    await t.actions.confirmFreeComplete();
    expect(t.deps.release).toHaveBeenLastCalledWith(A, {
      kind: 'matched-zip',
      identity: 'same',
      filesChecked: 2,
      filesFound: 2,
    });
    expect(t.card(keyA)?.phase).toBe('done');
  });

  // Why this test matters: Android writes through a picked directory are
  // unreliable; matchFolder must open with mode: 'read', never pass a
  // directory-picked handle as storedHandle, and a refused matched-zip
  // release must leave the card open with its refusal notice.
  it('opens folders read-only without storing directory handles and keeps refused releases open', async () => {
    const { BlobWriter, TextReader, ZipWriter } =
      await import('@zip.js/zip.js');
    const { MockOPFSDirectoryHandle } =
      await import('gps-plus-slam-app-framework/test-utils/browser-mocks');

    const makeZip = async (entries: Record<string, string>) => {
      const w = new ZipWriter(new BlobWriter('application/zip'), { level: 0 });
      for (const [p, txt] of Object.entries(entries)) {
        await w.add(p, new TextReader(txt));
      }
      return new Uint8Array(await (await w.close()).arrayBuffer());
    };

    const sessionA = new MockOPFSDirectoryHandle('recording-1000');
    sessionA.setStoredContent('session.json', '{"contextTag":"park"}');
    (
      (await sessionA.getDirectoryHandle('actions', {
        create: true,
      })) as InstanceType<typeof MockOPFSDirectoryHandle>
    ).setStoredContent('000001.json', '{"id":"dir-A"}');

    const sessionB = new MockOPFSDirectoryHandle('recording-2000');
    sessionB.setStoredContent('session.json', '{"contextTag":"park"}');
    (
      (await sessionB.getDirectoryHandle('actions', {
        create: true,
      })) as InstanceType<typeof MockOPFSDirectoryHandle>
    ).setStoredContent('000001.json', '{"id":"dir-B"}');
    (
      (await sessionB.getDirectoryHandle('images', {
        create: true,
      })) as InstanceType<typeof MockOPFSDirectoryHandle>
    ).setStoredContent('frame-000001.jpg', 'img');

    const folder = new MockOPFSDirectoryHandle('Zips');
    folder.setStoredContent(
      'dir-a.zip',
      (
        await makeZip({
          'session.json': '{"contextTag":"park"}',
          'actions/000001.json': '{"id":"dir-A"}',
        })
      ).slice().buffer
    );
    folder.setStoredContent(
      'dir-b.zip',
      (
        await makeZip({
          'session.json': '{"contextTag":"park"}',
          'actions/000001.json': '{"id":"dir-B"}',
        })
      ).slice().buffer
    );

    const showDirectoryPicker = vi.fn(() => Promise.resolve(folder));
    const t = setup({
      openRecording: vi.fn((ref: { sessionName: string }) =>
        Promise.resolve({
          session: ref.sessionName === A.sessionName ? sessionA : sessionB,
          scenario: null,
        })
      ),
      recallHandle: vi.fn(() => Promise.resolve(null)),
      release: vi.fn((): Promise<ReleaseOutcome> =>
        Promise.resolve({ kind: 'refused', reason: 'grown' })
      ),
      win: { showDirectoryPicker },
    });

    await t.actions.refresh();
    await t.actions.matchFolder();

    expect(showDirectoryPicker).toHaveBeenCalledWith({ mode: 'read' });
    await t.actions.complete(keyB, 'same-file');
    expect(t.deps.complete).toHaveBeenCalledWith(
      'same-file',
      expect.objectContaining({
        storedHandle: null,
        suggestedName: 'dir-b.zip',
      })
    );

    t.actions.askFreeComplete();
    await t.actions.confirmFreeComplete();
    expect(t.card(keyA)?.phase).toBe('open');
    expect(t.card(keyA)?.notice?.text).toContain('gained files');
  });
});
