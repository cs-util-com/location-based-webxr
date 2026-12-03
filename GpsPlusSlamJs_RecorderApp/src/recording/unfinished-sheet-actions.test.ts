import { configureStore } from '@reduxjs/toolkit';
import { describe, expect, it, vi } from 'vitest';
import type { WritableFileHandle } from 'gps-plus-slam-app-framework/storage/save-target';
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
  RECHECK_TIMEOUT_MS,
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

  // Why this test matters: the summary notice is shown immediately after the
  // first scan finishes, before any second scan; counting only zipMatch.status
  // === 'none' before matchScanFinished flips null to 'none' reported 0 not
  // found when unmatched cards existed.
  it('reports accurate not-found count in the summary notice on the first scan', async () => {
    const { BlobWriter, TextReader, ZipWriter } =
      await import('@zip.js/zip.js');
    const { MockOPFSDirectoryHandle } =
      await import('gps-plus-slam-app-framework/test-utils/browser-mocks');

    const w = new ZipWriter(new BlobWriter('application/zip'), { level: 0 });
    await w.add('session.json', new TextReader('{}'));
    await w.add('actions/000001.json', new TextReader('{"id":"only-A"}'));
    const zipA = new Uint8Array(await (await w.close()).arrayBuffer());

    const sessionA = new MockOPFSDirectoryHandle('recording-1000');
    sessionA.setStoredContent('session.json', '{}');
    (
      (await sessionA.getDirectoryHandle('actions', {
        create: true,
      })) as InstanceType<typeof MockOPFSDirectoryHandle>
    ).setStoredContent('000001.json', '{"id":"only-A"}');

    const sessionB = new MockOPFSDirectoryHandle('recording-2000');
    sessionB.setStoredContent('session.json', '{}');
    (
      (await sessionB.getDirectoryHandle('actions', {
        create: true,
      })) as InstanceType<typeof MockOPFSDirectoryHandle>
    ).setStoredContent('000001.json', '{"id":"unmatched-B"}');

    const folder = new MockOPFSDirectoryHandle('Zips');
    folder.setStoredContent('a.zip', zipA.slice().buffer);

    const t = setup({
      openRecording: vi.fn((ref: { sessionName: string }) =>
        Promise.resolve({
          session: ref.sessionName === A.sessionName ? sessionA : sessionB,
          scenario: null,
        })
      ),
      win: { showDirectoryPicker: vi.fn(() => Promise.resolve(folder)) },
    });

    await t.actions.refresh();
    await t.actions.matchFolder();

    expect(t.sheet().matchScan?.notice).toBe(
      'Checked 1 zip: 1 complete, 0 missing files, 1 not found.'
    );
  });

  // Why this test matters: across repeated folder and multi-file scans, the
  // in-memory handle passed to Complete must stay aligned with the card's
  // zipMatch, which is the latest finished scan's best match, so Complete
  // writes into the file the card names and never into one it no longer shows.
  it('keeps matched writable handles aligned with the latest scan match across scans', async () => {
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
    sessionA.setStoredContent('session.json', '{}');
    (
      (await sessionA.getDirectoryHandle('actions', {
        create: true,
      })) as InstanceType<typeof MockOPFSDirectoryHandle>
    ).setStoredContent('000001.json', '{"id":"A"}');
    const imgsA = (await sessionA.getDirectoryHandle('images', {
      create: true,
    })) as InstanceType<typeof MockOPFSDirectoryHandle>;
    imgsA.setStoredContent('frame-000001.jpg', 'img1');
    imgsA.setStoredContent('frame-000002.jpg', 'img2');

    const worseZip = await makeZip({
      'session.json': '{}',
      'actions/000001.json': '{"id":"A"}',
    });
    const betterZip = await makeZip({
      'session.json': '{}',
      'actions/000001.json': '{"id":"A"}',
      'images/frame-000001.jpg': 'img1',
    });

    const pickedDir = new MockOPFSDirectoryHandle('Picked');
    pickedDir.setStoredContent('worse.zip', worseZip.slice().buffer);
    const worseHandle = Object.assign(
      new MockOPFSFileHandle('worse.zip', pickedDir, 'worse.zip'),
      { requestPermission: vi.fn(() => Promise.resolve('granted' as const)) }
    );

    const readFolder = new MockOPFSDirectoryHandle('ReadFolder');
    readFolder.setStoredContent('better.zip', betterZip.slice().buffer);

    const t = setup({
      openRecording: vi.fn((ref: { sessionName: string }) =>
        Promise.resolve(
          ref.sessionName === A.sessionName
            ? { session: sessionA, scenario: null }
            : null
        )
      ),
      recallHandle: vi.fn(() => Promise.resolve(null)),
      win: {
        showOpenFilePicker: vi.fn(() => Promise.resolve([worseHandle])),
        showDirectoryPicker: vi.fn(() => Promise.resolve(readFolder)),
      },
    });

    await t.actions.refresh();
    // 1. Multi-file scan matches worse.zip (2 files) and stores worseHandle.
    await t.actions.matchFiles();
    expect(t.card(keyA)?.zipMatch?.status).toBe('incomplete');
    // 2. Folder scan finds better.zip (3 files, read-only): must drop worseHandle.
    await t.actions.matchFolder();
    expect(t.card(keyA)?.zipMatch).toMatchObject({
      status: 'incomplete',
      fileName: 'better.zip',
      filesFound: 3,
    });
    // 3. Another multi-file scan sees only worse.zip: this finished scan
    //    replaces the match with it, worse or not, and keeps its handle.
    await t.actions.matchFiles();
    expect(t.card(keyA)?.zipMatch).toMatchObject({
      status: 'incomplete',
      fileName: 'worse.zip',
      filesFound: 2,
    });

    await t.actions.complete(keyA, 'same-file');
    expect(t.deps.complete).toHaveBeenCalledWith(
      'same-file',
      expect.objectContaining({
        storedHandle: worseHandle,
        suggestedName: 'worse.zip',
      })
    );
  });

  // Why this test matters: a zip found complete can be replaced on the phone
  // by an older copy; the next scan must show the older copy's result, so
  // "Free" no longer offers to delete the browser copy on the first scan.
  it('lets a rescan replace a complete match with a worse one', async () => {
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
    sessionA.setStoredContent('session.json', '{}');
    (
      (await sessionA.getDirectoryHandle('actions', {
        create: true,
      })) as InstanceType<typeof MockOPFSDirectoryHandle>
    ).setStoredContent('000001.json', '{"id":"A"}');
    const full = { 'session.json': '{}', 'actions/000001.json': '{"id":"A"}' };
    const folder = new MockOPFSDirectoryHandle('Zips');
    folder.setStoredContent('a.zip', (await makeZip(full)).slice().buffer);
    const t = setup({
      openRecording: vi.fn((ref: { sessionName: string }) =>
        Promise.resolve(
          ref.sessionName === A.sessionName
            ? { session: sessionA, scenario: null }
            : null
        )
      ),
      win: { showDirectoryPicker: vi.fn(() => Promise.resolve(folder)) },
    });

    await t.actions.refresh();
    await t.actions.matchFolder();
    expect(t.card(keyA)?.zipMatch?.status).toBe('complete');

    // The zip is replaced by an older copy that lacks session.json.
    folder.setStoredContent(
      'a.zip',
      (await makeZip({ 'actions/000001.json': '{"id":"A"}' })).slice().buffer
    );
    await t.actions.matchFolder();
    expect(t.card(keyA)?.zipMatch).toMatchObject({
      status: 'incomplete',
      filesFound: 1,
    });
    t.actions.askFreeComplete();
    expect(t.sheet().dialog).toBeNull();
  });

  // Why this test matters: matchFolder is invoked from a click handler that
  // assumes actions never reject; a folder whose entries() throws must settle
  // cleanly with running=false instead of rejecting or leaving the progress
  // bar stuck.
  it('settles cleanly when enumerating a picked folder throws', async () => {
    const brokenDir = {
      entries: () => ({
        [Symbol.asyncIterator]: () => ({
          next: () =>
            Promise.reject(new DOMException('denied', 'NotAllowedError')),
        }),
      }),
    } as unknown as FileSystemDirectoryHandle;

    const t = setup({
      win: { showDirectoryPicker: vi.fn(() => Promise.resolve(brokenDir)) },
    });
    await t.actions.refresh();
    await expect(t.actions.matchFolder()).resolves.toBeUndefined();
    expect(t.sheet().matchScan?.running).toBe(false);
    expect(t.sheet().matchScan?.notice).toContain('Could not read');
  });

  // Why this test matters: starting a second scan while the first is in flight
  // aborts the first; when the first scan unwinds it must not dispatch
  // matchScanFinished and clobber the second scan's active running state.
  it('does not let a superseded scan overwrite a newer scan when exiting', async () => {
    let releaseFirstZip!: () => void;
    const firstZipWait = new Promise<void>((r) => {
      releaseFirstZip = r;
    });
    let releaseSecondZip!: () => void;
    const secondZipWait = new Promise<void>((r) => {
      releaseSecondZip = r;
    });

    const slowHandle1 = {
      name: 'slow1.zip',
      getFile: async () => {
        await firstZipWait;
        return new File(['not a zip'], 'slow1.zip');
      },
    } as unknown as WritableFileHandle;
    const slowHandle2 = {
      name: 'slow2.zip',
      getFile: async () => {
        await secondZipWait;
        return new File(['not a zip'], 'slow2.zip');
      },
    } as unknown as WritableFileHandle;

    let pickCount = 0;
    const t = setup({
      openRecording: vi.fn(() => Promise.resolve(null)),
      win: {
        showOpenFilePicker: vi.fn(() => {
          pickCount += 1;
          return Promise.resolve([pickCount === 1 ? slowHandle1 : slowHandle2]);
        }),
      },
    });
    await t.actions.refresh();

    const scan1 = t.actions.matchFiles();
    await Promise.resolve();
    const scan2 = t.actions.matchFiles();
    await Promise.resolve();

    // Unblock scan 1 so it unwinds while scan 2 is still running.
    releaseFirstZip();
    await scan1;
    expect(t.sheet().matchScan?.running).toBe(true);

    releaseSecondZip();
    await scan2;
    expect(t.sheet().matchScan?.running).toBe(false);
  });

  // Why this test matters: if a pre-write complete match survived a failed
  // write whose prepare() replaced a zero-byte file with session.json (same
  // file count), a second "Free" would delete the browser copy while the zip
  // on the phone still lacks session.json.
  it('invalidates a complete match when a write attempt starts and fails', async () => {
    const { BlobWriter, TextReader, ZipWriter } =
      await import('@zip.js/zip.js');
    const { MockOPFSDirectoryHandle } =
      await import('gps-plus-slam-app-framework/test-utils/browser-mocks');

    const w = new ZipWriter(new BlobWriter('application/zip'), { level: 0 });
    await w.add('actions/000001.json', new TextReader('{"id":"A"}'));
    await w.add('images/empty.jpg', new TextReader(''));
    const zipA = new Uint8Array(await (await w.close()).arrayBuffer());

    const sessionA = new MockOPFSDirectoryHandle('recording-1000');
    (
      (await sessionA.getDirectoryHandle('actions', {
        create: true,
      })) as InstanceType<typeof MockOPFSDirectoryHandle>
    ).setStoredContent('000001.json', '{"id":"A"}');
    (
      (await sessionA.getDirectoryHandle('images', {
        create: true,
      })) as InstanceType<typeof MockOPFSDirectoryHandle>
    ).setStoredContent('empty.jpg', '');

    const folder = new MockOPFSDirectoryHandle('Zips');
    folder.setStoredContent('a.zip', zipA.slice().buffer);

    const release = vi.fn((): Promise<ReleaseOutcome> =>
      Promise.resolve({ kind: 'refused', reason: 'no-metadata' })
    );
    const t = setup({
      openRecording: vi.fn((ref: { sessionName: string }) =>
        Promise.resolve(
          ref.sessionName === A.sessionName
            ? { session: sessionA, scenario: null }
            : null
        )
      ),
      complete: vi.fn(
        async (_target: unknown, req: { prepare?: () => Promise<void> }) => {
          await req.prepare?.();
          return { kind: 'failed' as const, message: 'No space left' };
        }
      ),
      release,
      win: { showDirectoryPicker: vi.fn(() => Promise.resolve(folder)) },
    });

    await t.actions.refresh();
    await t.actions.matchFolder();
    expect(t.card(keyA)?.zipMatch?.status).toBe('complete');

    // First Free is refused as no-metadata.
    t.actions.askFreeComplete();
    await t.actions.confirmFreeComplete();
    expect(release).toHaveBeenCalledTimes(1);
    expect(t.card(keyA)?.phase).toBe('open');

    // User taps Complete zip; prepare runs, then the write fails.
    await t.actions.complete(keyA, 'same-file');
    expect(t.card(keyA)?.phase).toBe('open');
    expect(t.card(keyA)?.zipMatch).toBeNull();

    // A second Free cannot even open the dialog or call release.
    t.actions.askFreeComplete();
    expect(t.sheet().dialog).toBeNull();
    await t.actions.confirmFreeComplete();
    expect(release).toHaveBeenCalledTimes(1);
  });

  // Why this test matters: complete() calls cancelMatch(), which aborts the
  // scan signal without bumping matchRunId. If an in-flight zip inspection
  // finishes after the write fails and the card reopens, onMatch must ignore
  // it when aborted so stale pre-write evidence cannot stamp "complete".
  it('ignores a late match from a cancelled scan after a failed write reopens the card', async () => {
    const { BlobWriter, TextReader, ZipWriter } =
      await import('@zip.js/zip.js');
    const { MockOPFSDirectoryHandle } =
      await import('gps-plus-slam-app-framework/test-utils/browser-mocks');

    const w = new ZipWriter(new BlobWriter('application/zip'), { level: 0 });
    await w.add('actions/000001.json', new TextReader('{"id":"A"}'));
    const zipBytes = new Uint8Array(await (await w.close()).arrayBuffer());

    const sessionA = new MockOPFSDirectoryHandle('recording-1000');
    (
      (await sessionA.getDirectoryHandle('actions', {
        create: true,
      })) as InstanceType<typeof MockOPFSDirectoryHandle>
    ).setStoredContent('000001.json', '{"id":"A"}');

    let zipReadStarted!: () => void;
    const zipReadStartedWait = new Promise<void>((r) => {
      zipReadStarted = r;
    });
    let releaseZip!: () => void;
    const zipGate = new Promise<void>((r) => {
      releaseZip = r;
    });
    const slowZipHandle = {
      name: 'a.zip',
      getFile: async () => {
        zipReadStarted();
        await zipGate;
        return new File([zipBytes], 'a.zip');
      },
    } as unknown as WritableFileHandle;

    const t = setup({
      openRecording: vi.fn((ref: { sessionName: string }) =>
        Promise.resolve(
          ref.sessionName === A.sessionName
            ? { session: sessionA, scenario: null }
            : null
        )
      ),
      complete: vi.fn(() =>
        Promise.resolve({ kind: 'failed' as const, message: 'No space left' })
      ),
      win: {
        showOpenFilePicker: vi.fn(() => Promise.resolve([slowZipHandle])),
      },
    });

    await t.actions.refresh();
    const scanPromise = t.actions.matchFiles();
    await zipReadStartedWait;

    // Starting Complete cancels the active scan, then the write fails and the card reopens.
    await t.actions.complete(keyA, 'same-file');
    expect(t.card(keyA)?.phase).toBe('open');
    expect(t.card(keyA)?.zipMatch).toBeNull();

    // The cancelled scan's in-flight zip read now resolves.
    releaseZip();
    await scanPromise;

    expect(t.card(keyA)?.zipMatch).toBeNull();
    expect(t.sheet().matchScan?.running).toBe(false);
    expect(t.sheet().matchScan?.cancelled).toBe(true);
  });

  // Why this test matters: a card found complete keeps "complete" while a
  // rescan runs, because a running scan never downgrades. If the zip was
  // replaced by an older copy that lacks files, a "Free" tapped before the
  // rescan ends would cancel it (which settles nothing) and delete the
  // browser copy on the first scan's evidence, losing the missing files.
  it('does not free on an earlier complete match while a rescan runs', async () => {
    const { BlobWriter, TextReader, ZipWriter } =
      await import('@zip.js/zip.js');
    const { MockOPFSDirectoryHandle } =
      await import('gps-plus-slam-app-framework/test-utils/browser-mocks');
    const { cardZipMatched } = await import('../state/unfinished-sheet-slice');
    const makeZip = async (entries: Record<string, string>) => {
      const w = new ZipWriter(new BlobWriter('application/zip'), { level: 0 });
      for (const [p, txt] of Object.entries(entries)) {
        await w.add(p, new TextReader(txt));
      }
      return new Uint8Array(await (await w.close()).arrayBuffer());
    };

    const sessionA = new MockOPFSDirectoryHandle('recording-1000');
    sessionA.setStoredContent('session.json', '{}');
    (
      (await sessionA.getDirectoryHandle('actions', {
        create: true,
      })) as InstanceType<typeof MockOPFSDirectoryHandle>
    ).setStoredContent('000001.json', '{"id":"A"}');
    const imgsA = (await sessionA.getDirectoryHandle('images', {
      create: true,
    })) as InstanceType<typeof MockOPFSDirectoryHandle>;
    imgsA.setStoredContent('frame-000001.jpg', 'img1');
    imgsA.setStoredContent('frame-000002.jpg', 'img2');
    const olderZip = await makeZip({
      'session.json': '{}',
      'actions/000001.json': '{"id":"A"}',
      'images/frame-000001.jpg': 'img1',
    });
    const folderOfZips = new MockOPFSDirectoryHandle('Folder');
    folderOfZips.setStoredContent('a.zip', olderZip.slice().buffer);

    let hold: Promise<void> | null = null;
    let letScanOn = (): void => undefined;
    const t = setup({
      openRecording: vi.fn(async (ref: { sessionName: string }) => {
        if (hold !== null) await hold;
        return ref.sessionName === A.sessionName
          ? { session: sessionA, scenario: null }
          : null;
      }),
      win: { showDirectoryPicker: vi.fn(() => Promise.resolve(folderOfZips)) },
    });
    await t.actions.refresh();
    t.store.dispatch(
      cardZipMatched({
        key: keyA,
        match: {
          status: 'complete',
          identity: 'same',
          fileName: 'a.zip',
          zipBytes: 2048,
          filesChecked: 4,
          filesFound: 4,
        },
      })
    );

    hold = new Promise((resolve) => {
      letScanOn = resolve;
    });
    const scan = t.actions.matchFolder();
    await vi.waitFor(() => expect(t.sheet().matchScan?.running).toBe(true));
    t.actions.askFreeComplete();
    expect(t.sheet().dialog).toBeNull();
    await t.actions.confirmFreeComplete();
    expect(t.deps.release).not.toHaveBeenCalled();

    hold = null;
    letScanOn();
    await scan;
    expect(t.card(keyA)?.zipMatch).toMatchObject({
      status: 'incomplete',
      fileName: 'a.zip',
    });
    t.actions.askFreeComplete();
    expect(t.sheet().dialog).toBeNull();
    expect(t.card(keyA)?.phase).toBe('open');
    expect(t.deps.release).not.toHaveBeenCalled();
  });

  // Why this test matters: both pickers stay usable while a scan runs. A
  // second pick that the browser refuses must not mark the running scan as
  // settled, or Free would open again and delete a browser copy on a match
  // that the still-running scan may overturn; the refusal still shows.
  it('keeps a scan running and Free refused when another pick fails meanwhile', async () => {
    const { MockOPFSDirectoryHandle } =
      await import('gps-plus-slam-app-framework/test-utils/browser-mocks');
    const { cardZipMatched } = await import('../state/unfinished-sheet-slice');
    const folderOfZips = new MockOPFSDirectoryHandle('Folder');
    folderOfZips.setStoredContent('a.zip', new Uint8Array([1, 2, 3]).buffer);

    let hold: Promise<void> | null = null;
    let letScanOn = (): void => undefined;
    const t = setup({
      openRecording: vi.fn(async () => {
        if (hold !== null) await hold;
        return null;
      }),
      win: {
        showDirectoryPicker: vi
          .fn()
          .mockResolvedValueOnce(folderOfZips)
          .mockRejectedValueOnce(new DOMException('blocked', 'SecurityError')),
        showOpenFilePicker: vi
          .fn()
          .mockRejectedValue(new DOMException('denied', 'NotAllowedError')),
      },
    });
    await t.actions.refresh();
    t.store.dispatch(
      cardZipMatched({
        key: keyA,
        match: {
          status: 'complete',
          identity: 'same',
          fileName: 'a.zip',
          zipBytes: 2048,
          filesChecked: 4,
          filesFound: 4,
        },
      })
    );

    hold = new Promise((resolve) => {
      letScanOn = resolve;
    });
    const scan = t.actions.matchFolder();
    await vi.waitFor(() => expect(t.sheet().matchScan?.running).toBe(true));
    await t.actions.matchFolder();
    await t.actions.matchFiles();
    expect(t.sheet().matchScan).toMatchObject({
      running: true,
      notice: 'Could not open those zip files.',
    });
    t.actions.askFreeComplete();
    expect(t.sheet().dialog).toBeNull();

    letScanOn();
    await scan;
    expect(t.sheet().matchScan?.running).toBe(false);
    expect(t.deps.release).not.toHaveBeenCalled();
  });

  // Why this test matters: Complete writes into the kept writable handle of
  // a card's match. A finished scan that found no zips at all settles the
  // card to "none"; a handle kept from an earlier pick would then send the
  // write into a file the card no longer names, so the handle goes with it.
  it('drops the kept writable handle when a finished scan found no zips', async () => {
    const { BlobWriter, TextReader, ZipWriter } =
      await import('@zip.js/zip.js');
    const { MockOPFSDirectoryHandle, MockOPFSFileHandle } =
      await import('gps-plus-slam-app-framework/test-utils/browser-mocks');
    const w = new ZipWriter(new BlobWriter('application/zip'), { level: 0 });
    await w.add('session.json', new TextReader('{}'));
    await w.add('actions/000001.json', new TextReader('{"id":"A"}'));
    const zip = new Uint8Array(await (await w.close()).arrayBuffer());

    const sessionA = new MockOPFSDirectoryHandle('recording-1000');
    sessionA.setStoredContent('session.json', '{}');
    (
      (await sessionA.getDirectoryHandle('actions', {
        create: true,
      })) as InstanceType<typeof MockOPFSDirectoryHandle>
    ).setStoredContent('000001.json', '{"id":"A"}');
    const pickedDir = new MockOPFSDirectoryHandle('Picked');
    pickedDir.setStoredContent('a.zip', zip.slice().buffer);
    const writable = Object.assign(
      new MockOPFSFileHandle('a.zip', pickedDir, 'a.zip'),
      { requestPermission: vi.fn(() => Promise.resolve('granted' as const)) }
    );
    const emptyFolder = new MockOPFSDirectoryHandle('Empty');

    const t = setup({
      openRecording: vi.fn((ref: { sessionName: string }) =>
        Promise.resolve(
          ref.sessionName === A.sessionName
            ? { session: sessionA, scenario: null }
            : null
        )
      ),
      recallHandle: vi.fn(() => Promise.resolve(null)),
      win: {
        showOpenFilePicker: vi.fn(() => Promise.resolve([writable])),
        showDirectoryPicker: vi.fn(() => Promise.resolve(emptyFolder)),
      },
    });
    await t.actions.refresh();
    await t.actions.matchFiles();
    expect(t.card(keyA)?.zipMatch).toMatchObject({
      status: 'complete',
      fileName: 'a.zip',
    });

    await t.actions.matchFolder();
    expect(t.card(keyA)?.zipMatch).toEqual({ status: 'none' });

    await t.actions.complete(keyA, 'same-file');
    expect(t.deps.complete).toHaveBeenCalledWith(
      'same-file',
      expect.objectContaining({ storedHandle: null })
    );
  });

  // Why this test matters: a full zip provides stronger proof than a
  // marker-only zip; even when the marker-only match came from a writable
  // multi-file pick, a full zip found later via folder scan must replace it.
  it('lets a full zip from a folder scan replace a writable end-marker-only match', async () => {
    const { BlobWriter, TextReader, ZipWriter } =
      await import('@zip.js/zip.js');
    const { MockOPFSDirectoryHandle, MockOPFSFileHandle } =
      await import('gps-plus-slam-app-framework/test-utils/browser-mocks');

    const buildZip = async (entries: Record<string, string>) => {
      const w = new ZipWriter(new BlobWriter('application/zip'), { level: 0 });
      for (const [p, v] of Object.entries(entries)) {
        await w.add(p, new TextReader(v));
      }
      return new Uint8Array(await (await w.close()).arrayBuffer());
    };

    const sessionA = new MockOPFSDirectoryHandle('recording-1000');
    const actionsDir = (await sessionA.getDirectoryHandle('actions', {
      create: true,
    })) as InstanceType<typeof MockOPFSDirectoryHandle>;
    actionsDir.setStoredContent('000001.json', '{"id":"A"}');
    actionsDir.setStoredContent(
      '000002.json',
      '{"type":"recording/endSession"}'
    );

    const markerOnlyZip = await buildZip({
      'actions/000001.json': '{"id":"A"}',
    });
    const fullZip = await buildZip({
      'actions/000001.json': '{"id":"A"}',
      'actions/000002.json': '{"type":"recording/endSession"}',
    });

    const pickDir = new MockOPFSDirectoryHandle('Picked');
    pickDir.setStoredContent('marker-only.zip', markerOnlyZip.slice().buffer);
    const writableMarkerHandle = Object.assign(
      new MockOPFSFileHandle('marker-only.zip', pickDir, 'marker-only.zip'),
      { requestPermission: vi.fn(() => Promise.resolve('granted' as const)) }
    );
    const readFolder = new MockOPFSDirectoryHandle('Folder');
    readFolder.setStoredContent('full.zip', fullZip.slice().buffer);

    const t = setup({
      openRecording: vi.fn((ref: { sessionName: string }) =>
        Promise.resolve(
          ref.sessionName === A.sessionName
            ? { session: sessionA, scenario: null }
            : null
        )
      ),
      win: {
        showOpenFilePicker: vi.fn(() =>
          Promise.resolve([writableMarkerHandle])
        ),
        showDirectoryPicker: vi.fn(() => Promise.resolve(readFolder)),
      },
    });

    await t.actions.refresh();
    await t.actions.matchFiles();
    expect(t.card(keyA)?.zipMatch).toMatchObject({
      status: 'complete',
      endMarkerOnly: true,
      fileName: 'marker-only.zip',
    });

    await t.actions.matchFolder();
    expect(t.card(keyA)?.zipMatch).toMatchObject({
      status: 'complete',
      fileName: 'full.zip',
      filesFound: 2,
    });
    const upgraded = t.card(keyA)?.zipMatch;
    expect(
      upgraded?.status === 'complete' && upgraded.endMarkerOnly
    ).toBeFalsy();
  });
});

/** Two recordings in browser storage and a folder holding a complete zip
 *  of each, matched by a finished folder scan. Each recording holds
 *  `images` image files (at least 2). */
async function freeFixture({ images = 2 }: { images?: number } = {}) {
  const { BlobWriter, TextReader, ZipWriter } = await import('@zip.js/zip.js');
  const { MockOPFSDirectoryHandle } =
    await import('gps-plus-slam-app-framework/test-utils/browser-mocks');
  type Dir = InstanceType<typeof MockOPFSDirectoryHandle>;
  const makeZip = async (entries: Record<string, string>) => {
    const w = new ZipWriter(new BlobWriter('application/zip'), { level: 0 });
    for (const [p, txt] of Object.entries(entries)) {
      await w.add(p, new TextReader(txt));
    }
    return new Uint8Array(await (await w.close()).arrayBuffer());
  };
  const makeSession = async (name: string, files: Record<string, string>) => {
    const session = new MockOPFSDirectoryHandle(name);
    for (const [path, text] of Object.entries(files)) {
      const parts = path.split('/');
      let dir: Dir = session;
      for (const part of parts.slice(0, -1)) {
        dir = (await dir.getDirectoryHandle(part, { create: true })) as Dir;
      }
      dir.setStoredContent(parts[parts.length - 1]!, text);
    }
    return session;
  };
  const filesOf = (id: string): Record<string, string> => {
    const files: Record<string, string> = {
      'session.json': '{"contextTag":"park"}',
      'actions/000001.json': `{"id":"${id}"}`,
    };
    for (let i = 1; i <= Math.max(2, images); i++) {
      files[`images/frame-${String(i).padStart(6, '0')}.jpg`] =
        `img-${id}-${i}`;
    }
    return files;
  };
  const sessionA = await makeSession(A.sessionName, filesOf('A'));
  const sessionB = await makeSession(B.sessionName, filesOf('B'));
  const olderA = filesOf('A');
  delete olderA['images/frame-000002.jpg'];
  const zips = new MockOPFSDirectoryHandle('Download');
  zips.setStoredContent('a.zip', (await makeZip(filesOf('A'))).slice().buffer);
  zips.setStoredContent('b.zip', (await makeZip(filesOf('B'))).slice().buffer);
  const t = setup({
    openRecording: vi.fn((ref: { sessionName: string }) =>
      Promise.resolve({
        session: ref.sessionName === A.sessionName ? sessionA : sessionB,
        scenario: null,
      })
    ),
    recallHandle: vi.fn(() => Promise.resolve(null)),
    win: { showDirectoryPicker: vi.fn(() => Promise.resolve(zips)) },
  });
  await t.actions.refresh();
  await t.actions.matchFolder();
  expect(t.card(keyA)?.zipMatch?.status).toBe('complete');
  expect(t.card(keyB)?.zipMatch?.status).toBe('complete');
  const replaceWithOlderA = async () =>
    zips.setStoredContent('a.zip', (await makeZip(olderA)).slice().buffer);
  /** The zip of A rewritten to hold these extra files too. */
  const rewriteA = async (extra: Record<string, string>) =>
    zips.setStoredContent(
      'a.zip',
      (await makeZip({ ...filesOf('A'), ...extra })).slice().buffer
    );
  return { ...t, zips, sessionA, replaceWithOlderA, rewriteA };
}

/** Runs `work` under fake timers, moving the clock `stepMs` at a time
 *  until it settles (at most `maxSteps` steps). */
async function underFakeClock<T>(
  work: () => Promise<T>,
  stepMs: number,
  maxSteps = 1000
): Promise<T> {
  vi.useFakeTimers();
  try {
    let settled = false;
    const running = work().finally(() => {
      settled = true;
    });
    for (let i = 0; i < maxSteps && !settled; i++) {
      await vi.advanceTimersByTimeAsync(stepMs);
    }
    expect(settled).toBe(true);
    return await running;
  } finally {
    vi.useRealTimers();
  }
}

/** Every browser-storage and picked-folder file read takes `ms` on the
 *  fake clock, as on a slow phone. Returns the undo. */
async function slowFileReads(ms: number): Promise<() => void> {
  const { MockOPFSFileHandle } =
    await import('gps-plus-slam-app-framework/test-utils/browser-mocks');
  const read = MockOPFSFileHandle.prototype.getFile;
  const spy = vi
    .spyOn(MockOPFSFileHandle.prototype, 'getFile')
    .mockImplementation(function (
      this: InstanceType<typeof MockOPFSFileHandle>
    ) {
      return new Promise<File>((resolve, reject) => {
        setTimeout(() => {
          void read.call(this).then(resolve, reject);
        }, ms);
      });
    });
  return () => spy.mockRestore();
}

describe('Free reads the matched zip again', () => {
  // Why this test matters: a card keeps "complete" from an earlier scan
  // while the zip on the phone can be replaced by an older copy since (a
  // cancelled rescan, or none at all). Freeing on the stored match would
  // delete the files only the browser copy still holds.
  it('releases nothing when the zip was replaced by an older copy after the match', async () => {
    const t = await freeFixture();
    await t.replaceWithOlderA();

    t.actions.askFreeComplete();
    await t.actions.confirmFreeComplete();

    expect(t.deps.release).not.toHaveBeenCalledWith(A, expect.anything());
    expect(t.card(keyA)?.phase).toBe('open');
    expect(t.card(keyA)?.zipMatch).toMatchObject({
      status: 'incomplete',
      fileName: 'a.zip',
      missingImages: 1,
    });
    expect(t.card(keyA)?.notice?.text).toContain('changed');
    expect(t.card(keyA)?.notice?.text).toContain('check');
  });

  // Why this test matters: a zip deleted after the match can prove nothing;
  // the browser copy is then the only copy of the recording.
  it('releases nothing when the zip was deleted after the match', async () => {
    const t = await freeFixture();
    await t.zips.removeEntry('a.zip');

    t.actions.askFreeComplete();
    await t.actions.confirmFreeComplete();

    expect(t.deps.release).not.toHaveBeenCalledWith(A, expect.anything());
    expect(t.card(keyA)?.phase).toBe('open');
    expect(t.card(keyA)?.zipMatch?.status).not.toBe('complete');
    expect(t.card(keyA)?.notice?.text).toContain('changed');
  });

  // Why this test matters: the check must not stop a free whose zip still
  // holds every file.
  it('releases as before when the zip is unchanged', async () => {
    const t = await freeFixture();

    t.actions.askFreeComplete();
    await t.actions.confirmFreeComplete();

    expect(t.deps.release).toHaveBeenCalledWith(A, {
      kind: 'matched-zip',
      identity: 'same',
      filesChecked: 4,
      filesFound: 4,
    });
    expect(t.card(keyA)?.phase).toBe('done');
    expect(t.card(keyB)?.phase).toBe('done');
  });

  // Why this test matters: a zip that lacks only the bare end marker counts
  // as complete by the matcher's rule; the check reads it by the same rule,
  // so such a zip, unchanged, is still freed, and the notice says what was
  // missing.
  it('releases an end-marker-only match whose zip is unchanged', async () => {
    const t = await freeFixture();
    const actionsDir = (await t.sessionA.getDirectoryHandle(
      'actions'
    )) as typeof t.sessionA;
    // Stop wrote the end marker after the zip was built.
    actionsDir.setStoredContent(
      '000002.json',
      '{"type":"recording/endSession"}'
    );
    await t.actions.matchFolder();
    expect(t.card(keyA)?.zipMatch).toMatchObject({
      status: 'complete',
      endMarkerOnly: true,
    });

    t.actions.askFreeComplete();
    await t.actions.confirmFreeComplete();

    expect(t.deps.release).toHaveBeenCalledWith(A, {
      kind: 'matched-zip',
      identity: 'same',
      filesChecked: 5,
      filesFound: 4,
      endMarkerOnly: true,
    });
    expect(t.card(keyA)?.phase).toBe('done');
    expect(t.card(keyA)?.notice?.text).toContain('end marker');
    expect(t.card(keyA)?.notice?.text).not.toContain('every file is in');
  });

  // Why this test matters: one changed zip among several must keep only
  // its own browser copy; the others are freed in the same tap.
  it('frees only the unchanged ones when several are freed at once', async () => {
    const t = await freeFixture();
    await t.replaceWithOlderA();

    t.actions.askFreeComplete();
    expect(t.sheet().dialog).toEqual({
      kind: 'free-complete',
      keys: [keyA, keyB],
    });
    await t.actions.confirmFreeComplete();

    expect(t.deps.release).toHaveBeenCalledTimes(1);
    expect(t.deps.release).toHaveBeenCalledWith(B, expect.anything());
    expect(t.card(keyA)?.phase).toBe('open');
    expect(t.card(keyA)?.zipMatch?.status).toBe('incomplete');
    expect(t.card(keyB)?.phase).toBe('done');
  });

  // Why this test matters: a "complete" this page has no zip for, none it
  // could read again, proves nothing, so Free keeps the browser copy.
  it('releases nothing on a complete match without a zip to read again', async () => {
    const { cardZipMatched } = await import('../state/unfinished-sheet-slice');
    const t = setup();
    await t.actions.refresh();
    t.store.dispatch(
      cardZipMatched({
        key: keyA,
        match: {
          status: 'complete',
          identity: 'same',
          fileName: 'a.zip',
          zipBytes: 512,
          filesChecked: 1,
          filesFound: 1,
        },
      })
    );

    t.actions.askFreeComplete();
    await t.actions.confirmFreeComplete();

    expect(t.deps.release).not.toHaveBeenCalled();
    expect(t.card(keyA)?.phase).toBe('open');
    expect(t.card(keyA)?.zipMatch?.status).not.toBe('complete');
  });

  // Why this test matters: a read that never answers (a stalled file) must
  // not keep the card `deleting` for good, which disables every button on
  // the blocking sheet; it frees nothing and the card opens again. A
  // stalled folder stalls every zip of it, so the deadline holds for the
  // whole run: two cards wait once, not twice. Nothing was read, so each
  // card keeps the match it had and Free can be tried again.
  it('opens the cards again within one deadline when reading them again never answers', async () => {
    const t = await freeFixture();
    vi.mocked(t.deps.openRecording).mockImplementation(
      () => new Promise(() => {})
    );
    vi.useFakeTimers();
    try {
      t.actions.askFreeComplete();
      const freeing = t.actions.confirmFreeComplete();
      await vi.advanceTimersByTimeAsync(RECHECK_TIMEOUT_MS);
      expect(t.card(keyB)?.phase).toBe('open');
      await freeing;
    } finally {
      vi.useRealTimers();
    }

    expect(t.deps.release).not.toHaveBeenCalled();
    const shown = (key: string) => {
      const c = t.card(key);
      return [c?.phase, c?.zipMatch?.status];
    };
    expect([shown(keyA), shown(keyB)]).toEqual([
      ['open', 'complete'],
      ['open', 'complete'],
    ]);
    expect(t.card(keyA)?.notice?.text).toContain('could not be read');
    expect(t.card(keyA)?.notice?.text).toContain('Free');
  });

  // Why this test matters: reading a large recording again reads every
  // file of its browser copy, which on a slow phone can take longer than
  // the deadline while it never stops making progress. Cutting it off would
  // make Free refuse that recording every time. The cases sweep the time
  // one file read takes: the deadline holds off as long as the matcher
  // reports progress (every 25 files) within it, and a read slower than
  // that still refuses, keeping its match.
  it.each([
    { perFileMs: 100, images: 300, freed: true },
    { perFileMs: 500, images: 60, freed: true },
    { perFileMs: 700, images: 40, freed: true },
    { perFileMs: 900, images: 40, freed: false },
  ])(
    'frees a card whose read outlasts the deadline while it makes progress ($perFileMs ms per file, freed: $freed)',
    async ({ perFileMs, images, freed }) => {
      const t = await freeFixture({ images });
      // The whole read of one recording takes longer than the deadline.
      expect((images + 3) * perFileMs).toBeGreaterThan(RECHECK_TIMEOUT_MS);
      const restore = await slowFileReads(perFileMs);
      try {
        t.actions.askFreeComplete();
        await underFakeClock(() => t.actions.confirmFreeComplete(), perFileMs);
      } finally {
        restore();
      }

      expect(t.card(keyA)?.phase).toBe(freed ? 'done' : 'open');
      expect(t.card(keyA)?.zipMatch?.status).toBe('complete');
      expect(t.deps.release).toHaveBeenCalledTimes(freed ? 2 : 0);
      expect(vi.mocked(t.deps.release).mock.calls[0]).toEqual(
        freed
          ? [
              A,
              {
                kind: 'matched-zip',
                identity: 'same',
                filesChecked: images + 2,
                filesFound: images + 2,
              },
            ]
          : undefined
      );
    }
  );

  // Why this test matters: deleting a browser copy (a folder walk, then a
  // recursive delete) can take longer than the deadline. The deadline
  // bounds the reads only; were it left running through a release, it
  // would cut off the next card's read, and an abort cannot be undone, so
  // every later card would be refused although no read stalled.
  it('frees the next card when a release takes longer than the deadline', async () => {
    const t = await freeFixture();
    vi.mocked(t.deps.release).mockImplementation(
      () =>
        new Promise((resolve) => {
          setTimeout(
            () => resolve({ kind: 'released' }),
            RECHECK_TIMEOUT_MS * 1.5
          );
        })
    );

    t.actions.askFreeComplete();
    await underFakeClock(() => t.actions.confirmFreeComplete(), 1000);

    expect(t.deps.release).toHaveBeenCalledTimes(2);
    expect(t.card(keyA)?.phase).toBe('done');
    expect(t.card(keyB)?.phase).toBe('done');
  });

  // Why this test matters: a card whose read was cut off learned nothing
  // new about its zip, so it keeps its match and its kept zip, and Free can
  // simply be tapped again without picking the folder again (still safe:
  // every Free reads the zip again first). A card whose read did answer
  // takes the new result, also a worse one.
  it('keeps the match of a card whose read was cut off, and takes the new result of one that answered', async () => {
    const t = await freeFixture();
    await t.replaceWithOlderA();
    const open = vi.mocked(t.deps.openRecording);
    const answer = open.getMockImplementation()!;
    open.mockImplementation((ref) =>
      ref.sessionName === B.sessionName ? new Promise(() => {}) : answer(ref)
    );

    t.actions.askFreeComplete();
    await underFakeClock(() => t.actions.confirmFreeComplete(), 1000);

    expect(t.deps.release).not.toHaveBeenCalled();
    expect(t.card(keyA)?.phase).toBe('open');
    expect(t.card(keyA)?.zipMatch?.status).toBe('incomplete');
    expect(t.card(keyB)?.phase).toBe('open');
    expect(t.card(keyB)?.zipMatch?.status).toBe('complete');

    open.mockImplementation(answer);
    t.actions.askFreeComplete();
    expect(t.sheet().dialog).toEqual({ kind: 'free-complete', keys: [keyB] });
    await t.actions.confirmFreeComplete();

    expect(t.deps.win.showDirectoryPicker).toHaveBeenCalledTimes(1);
    expect(t.deps.release).toHaveBeenCalledTimes(1);
    expect(t.deps.release).toHaveBeenCalledWith(B, expect.anything());
    expect(t.card(keyB)?.phase).toBe('done');
  });

  // Why this test matters: the release proof must describe the zip as it
  // is now, not as an earlier scan saw it. Here the recording gained a
  // file after the scan and the zip was rewritten to hold it too, so the
  // scan's counts (4 of 4) and the fresh read's (5 of 5) differ.
  it('builds the release proof from the fresh read, not from the scan', async () => {
    const t = await freeFixture();
    const images = await t.sessionA.getDirectoryHandle('images');
    (images as typeof t.sessionA).setStoredContent(
      'frame-000003.jpg',
      'img-A-3'
    );
    await t.rewriteA({ 'images/frame-000003.jpg': 'img-A-3' });
    expect(t.card(keyA)?.zipMatch).toMatchObject({
      filesChecked: 4,
      filesFound: 4,
    });

    t.actions.askFreeComplete();
    await t.actions.confirmFreeComplete();

    expect(t.deps.release).toHaveBeenCalledWith(A, {
      kind: 'matched-zip',
      identity: 'same',
      filesChecked: 5,
      filesFound: 5,
    });
    expect(t.card(keyA)?.phase).toBe('done');
  });

  // Why this test matters: the deadline bounds a stall, not the run. Reads
  // that each answer, but together take longer than one deadline (large
  // zips, a slow card), must still free every card; cutting the run short
  // would tell the user to pick zips that were never touched.
  it('frees every card when each read answers but the run outlasts one deadline', async () => {
    const t = await freeFixture();
    const open = vi.mocked(t.deps.openRecording);
    const answer = open.getMockImplementation()!;
    const slow = (RECHECK_TIMEOUT_MS * 3) / 4;
    open.mockImplementation(
      (ref) =>
        new Promise((resolve) => {
          setTimeout(() => resolve(answer(ref)), slow);
        })
    );
    vi.useFakeTimers();
    try {
      t.actions.askFreeComplete();
      const freeing = t.actions.confirmFreeComplete();
      for (let i = 0; i < 4; i++) await vi.advanceTimersByTimeAsync(slow);
      await freeing;
    } finally {
      vi.useRealTimers();
    }

    expect(t.deps.release).toHaveBeenCalledTimes(2);
    expect(t.card(keyA)?.phase).toBe('done');
    expect(t.card(keyB)?.phase).toBe('done');
  });

  // Why this test matters: when the zip is untouched but the browser copy
  // gained files after the match, telling the user the zip changed sends
  // them to pick a zip that is fine; the notice must name what happened.
  it('says the recording gained files when the browser copy grew after the match', async () => {
    const t = await freeFixture();
    const images = await t.sessionA.getDirectoryHandle('images');
    (images as typeof t.sessionA).setStoredContent(
      'frame-000003.jpg',
      'img-A-3'
    );

    t.actions.askFreeComplete();
    await t.actions.confirmFreeComplete();

    expect(t.deps.release).not.toHaveBeenCalledWith(A, expect.anything());
    expect(t.card(keyA)?.phase).toBe('open');
    expect(t.card(keyA)?.zipMatch?.status).toBe('incomplete');
    expect(t.card(keyA)?.notice?.text).toContain('gained files');
  });
});

describe('Cancel settles a scan at once', () => {
  // Why this test matters: Cancel must settle a scan at once. A session
  // open that never answers otherwise keeps the scan running, and with it
  // "Free" disabled as "Checking zips..." until a reload.
  it('settles a cancelled scan while a session open never answers', async () => {
    const { MockOPFSDirectoryHandle } =
      await import('gps-plus-slam-app-framework/test-utils/browser-mocks');
    const zips = new MockOPFSDirectoryHandle('Download');
    zips.setStoredContent('a.zip', new Uint8Array([1, 2, 3]).buffer);
    let stall = false;
    const opens = vi.fn();
    const t = setup({
      openRecording: vi.fn(() => {
        if (!stall) return Promise.resolve(null);
        opens();
        return new Promise<never>(() => {});
      }),
      win: { showDirectoryPicker: vi.fn(() => Promise.resolve(zips)) },
    });
    await t.actions.refresh();
    stall = true;
    const scan = t.actions.matchFolder();
    await vi.waitFor(() => expect(opens).toHaveBeenCalled());
    expect(t.sheet().matchScan?.running).toBe(true);

    t.actions.cancelMatch();

    await vi.waitFor(() => expect(t.sheet().matchScan?.running).toBe(false), {
      timeout: 1000,
    });
    expect(t.sheet().matchScan?.cancelled).toBe(true);
    await scan;
  });

  // Why this test matters: listing a picked folder (a cloud folder, a
  // removed card) can stall before any zip is found. Cancel must settle
  // the scan then too, or the sheet shows "Checking zips..." with Free
  // disabled until a reload.
  it('settles a cancelled scan while the picked folder listing never answers', async () => {
    const listing = vi.fn();
    const stalled = {
      kind: 'directory',
      name: 'Download',
      entries: () => ({
        [Symbol.asyncIterator]() {
          return this;
        },
        next: () => {
          listing();
          return new Promise<never>(() => {});
        },
      }),
    } as unknown as FileSystemDirectoryHandle;
    const t = setup({
      win: { showDirectoryPicker: vi.fn(() => Promise.resolve(stalled)) },
    });
    await t.actions.refresh();
    const scan = t.actions.matchFolder();
    await vi.waitFor(() => expect(listing).toHaveBeenCalled());
    expect(t.sheet().matchScan?.running).toBe(true);

    t.actions.cancelMatch();

    await vi.waitFor(() => expect(t.sheet().matchScan?.running).toBe(false), {
      timeout: 1000,
    });
    expect(t.sheet().matchScan?.cancelled).toBe(true);
    await scan;
  });
});
