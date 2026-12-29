import { configureStore } from '@reduxjs/toolkit';
import { describe, expect, it, vi } from 'vitest';
import { resetSlamAppState } from 'gps-plus-slam-app-framework/state';
import type { WritableFileHandle } from 'gps-plus-slam-app-framework/storage/save-target';
import { recordingCounterReducer } from '../state/recording-counter';
import {
  cardStatsFound,
  isBusy,
  queueStarted,
  selectAutoFree,
  selectBusyPickNotice,
  selectShownCards,
  selectSpaceShortfall,
  selectStartBlock,
  selectUnfinishedSheet,
  unfinishedSheetReducer,
} from '../state/unfinished-sheet-slice';
import {
  bytesToRewrite,
  PLANNED_RECORDING_MINUTES,
  RECORDING_BYTES_PER_MINUTE,
} from '../storage/storage-space';
import type { CompleteOutcome } from './complete-zip';
import type { ZipToCompare } from './rewritten-zip';
import {
  createUnfinishedSheetActions,
  LOAD_TIMEOUT_MS,
  RECALL_TIMEOUT_MS,
  RECHECK_TIMEOUT_MS,
  ZIP_UNCHANGED,
  type UnfinishedSheetDeps,
} from './unfinished-sheet-actions';
import {
  loadUnfinished,
  releaseUnfinished,
  type ReleaseOutcome,
  type ReleaseProof,
  type UnfinishedDeps,
} from './unfinished-recordings';
import {
  createPendingExportStore,
  type PendingExportStore,
} from '../storage/pending-exports';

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

/** The zip a proof shows the release. */
function zipShownBy(proof: ReleaseProof): ZipToCompare {
  if (proof.kind === 'accepted-loss' || typeof proof.zip !== 'object') {
    throw new Error('the proof shows no zip');
  }
  return proof.zip;
}

/** The two ends of a load the test answers by hand. */
interface Settle {
  resolve: (found: Awaited<ReturnType<UnfinishedSheetDeps['load']>>) => void;
  reject: (err: unknown) => void;
}

function setup(over: Partial<UnfinishedSheetDeps> = {}) {
  const store = configureStore({
    reducer: {
      unfinishedSheet: unfinishedSheetReducer,
      recordingCounter: recordingCounterReducer,
    },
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
    recallZipOnly: vi.fn(() => Promise.resolve([])),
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

  // Why this test matters: what only the zip had is read back for this
  // recording and handed on, or the completed zip lacks it for good.
  it('hands a completion what was kept of the zip', async () => {
    const part = { subdir: 'qr', contribute: () => Promise.resolve(0) };
    const t = setup({ recallZipOnly: vi.fn(() => Promise.resolve([part])) });
    await t.actions.refresh();
    await t.actions.complete(keyA, 'new-file');
    expect(t.deps.recallZipOnly).toHaveBeenCalledExactlyOnceWith(A);
    expect(t.deps.complete).toHaveBeenCalledExactlyOnceWith(
      'new-file',
      expect.objectContaining({ zipOnly: [part] })
    );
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
      zip: expect.anything(),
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

  // Why this test matters: a zip written to a second time is released only on
  // its bytes. The text must not call one complete that is not, nor promise
  // that another try helps, and it must name what the new zip may lack.
  it.each([
    ['zip-differs', /a\.zip does not hold.*Save as a new file/, /complete in/],
    [
      'zip-only-unreadable',
      /a\.zip holds the recording, but .*QR.*log.*may be missing.*Accept loss/,
      /[Tt]ry again/,
    ],
    ['not-compared', /a\.zip was not compared.*Try again/, /complete in/],
  ] as const)(
    'says truthfully why a copy is kept: %s',
    async (reason, says, never) => {
      const t = setup({
        release: vi.fn((): Promise<ReleaseOutcome> =>
          Promise.resolve({ kind: 'refused', reason })
        ),
      });
      await t.actions.refresh();
      await t.actions.complete(keyA, 'same-file');
      expect(t.card(keyA)?.phase).toBe('open');
      expect(t.card(keyA)?.notice?.text).toMatch(says);
      expect(t.card(keyA)?.notice?.text).not.toMatch(never);
    }
  );

  // Why this test matters: the release can prove the bytes only of the file
  // that was written, and a drive that hangs must not hold the card for ever.
  it('shows the release the file that was written, for a limited time', async () => {
    vi.useFakeTimers();
    try {
      const file = new File(['zip'], 'a.zip');
      let hung = false;
      let shownFile: Blob | null = null;
      const t = setup({
        complete: vi.fn(() =>
          Promise.resolve(
            written({
              handle: {
                getFile: () => Promise.resolve(file),
              } as FileSystemFileHandle,
            })
          )
        ),
        release: vi.fn(async (_ref: unknown, proof: ReleaseProof) => {
          const zip = zipShownBy(proof);
          shownFile = await zip.file();
          zip.onStep?.();
          hung = true;
          await new Promise((stopped) => {
            zip.signal?.addEventListener('abort', stopped);
          });
          return { kind: 'refused', reason: 'not-compared' } as const;
        }),
      });
      await t.actions.refresh();
      const completing = t.actions.complete(keyA, 'same-file');
      await vi.waitFor(() => expect(hung).toBe(true));
      await vi.advanceTimersByTimeAsync(RECHECK_TIMEOUT_MS - 100);
      expect(t.card(keyA)?.phase).toBe('writing');
      await vi.advanceTimersByTimeAsync(200);
      await completing;
      expect(shownFile).toBe(file);
      expect(t.card(keyA)?.phase).toBe('open');
    } finally {
      vi.useRealTimers();
    }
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

  // Why this test matters: the store reset at a new recording makes the
  // list unknown, because that recording may leave an incomplete zip. A
  // load started before the reset (browser Back on the summary shows the
  // setup screen first) can answer after it; its answer was read before the
  // reset, so it must not lift the Start block, nor set the retry state.
  // The load started after the reset decides. Swept over a load that
  // answers with a list and one that fails.
  it.each([
    {
      ends: 'with a list',
      settle: (answer: Settle) => answer.resolve({ entries: [], unlisted: [] }),
    },
    {
      ends: 'with an error',
      settle: (answer: Settle) => answer.reject(new Error('opfs')),
    },
  ])(
    'keeps Start blocked when a load from before the reset ends $ends after it',
    async ({ settle }) => {
      let answer!: Settle;
      const t = setup({
        load: vi.fn(
          () =>
            new Promise<Awaited<ReturnType<UnfinishedSheetDeps['load']>>>(
              (resolve, reject) => {
                answer = { resolve, reject };
              }
            )
        ),
      });
      const before = t.actions.refresh();
      t.store.dispatch(resetSlamAppState());
      settle(answer);
      await before;

      expect(selectStartBlock(t.sheet())).toBe('checking');
      expect(t.sheet().loadFailed).toBe(false);
      // No load runs any more, so Retry is not shown as checking.
      expect(t.sheet().checking).toBe(false);
      expect(t.sheet().cards).toEqual([]);
      expect(t.deps.countFolder).not.toHaveBeenCalled();

      vi.mocked(t.deps.load).mockResolvedValueOnce({
        entries: [],
        unlisted: [],
      });
      await t.actions.refresh();
      expect(selectStartBlock(t.sheet())).toBeNull();
    }
  );

  // Why this test matters: a refused Start reloads the list while the
  // setup screen's load may still run, so two loads overlap. Only the
  // newest decides: an older one that answers last read the list before
  // the newer one, so it must not put back a card the newer list no
  // longer holds (one the user decided in between), nor set the retry
  // state.
  it.each([
    {
      ends: 'with a list',
      settle: (answer: Settle) =>
        answer.resolve({
          entries: [{ ...A, recordedAt: 5000, fileName: 'a.zip' }],
          unlisted: [],
        }),
    },
    {
      ends: 'with an error',
      settle: (answer: Settle) => answer.reject(new Error('opfs')),
    },
  ])(
    'drops an older overlapping load that ends $ends after the newer one',
    async ({ settle }) => {
      const answers: Settle[] = [];
      const t = setup({
        load: vi.fn(
          () =>
            new Promise<Awaited<ReturnType<UnfinishedSheetDeps['load']>>>(
              (resolve, reject) => {
                answers.push({ resolve, reject });
              }
            )
        ),
      });
      const older = t.actions.refresh();
      const newer = t.actions.refresh();
      answers[1]!.resolve({ entries: [], unlisted: [] });
      await newer;
      expect(selectStartBlock(t.sheet())).toBeNull();

      settle(answers[0]!);
      await older;

      expect(t.sheet().cards).toEqual([]);
      expect(t.sheet().loadFailed).toBe(false);
      expect(selectStartBlock(t.sheet())).toBeNull();
    }
  );

  // Why this test matters: a load from before the reset that runs into its
  // time limit after it says nothing about the list since the reset, so it
  // must not set the retry state either.
  it('drops a load from before the reset that times out after it', async () => {
    vi.useFakeTimers();
    try {
      const t = setup({ load: vi.fn(() => new Promise<never>(() => {})) });
      const before = t.actions.refresh();
      t.store.dispatch(resetSlamAppState());
      await vi.advanceTimersByTimeAsync(LOAD_TIMEOUT_MS);
      await before;
      expect(t.sheet().loadFailed).toBe(false);
      expect(selectStartBlock(t.sheet())).toBe('checking');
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

  // Why this test matters: matching must be read-only (nothing is released
  // while the scan runs), must keep multi-file handles for Complete's
  // permission request, and must free complete cards only after the scan
  // finished, using the matched-zip proof.
  it('matches zips read-only, frees complete copies after the scan, and reuses multi-file handles', async () => {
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
    const release = vi.mocked(t.deps.release);
    release.mockImplementation(() => {
      // Matching is read-only: nothing is released while the scan runs.
      expect(t.sheet().matchScan?.running).toBe(false);
      return Promise.resolve({ kind: 'released' });
    });
    await t.actions.matchFiles();

    // The complete copy was freed by itself, with the matched-zip proof.
    expect(release).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenLastCalledWith(A, {
      kind: 'matched-zip',
      identity: 'same',
      filesChecked: 2,
      filesFound: 2,
      zip: expect.anything(),
    });
    expect(t.card(keyA)?.phase).toBe('done');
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
    // The free after the scan was refused: A stays listed with the reason.
    expect(t.card(keyA)?.phase).toBe('open');
    expect(t.card(keyA)?.notice?.text).toContain('gained files');
    await t.actions.complete(keyB, 'same-file');
    expect(t.deps.complete).toHaveBeenCalledWith(
      'same-file',
      expect.objectContaining({
        storedHandle: null,
        suggestedName: 'dir-b.zip',
      })
    );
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
  // no free deletes the browser copy on the first scan's evidence.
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
      // Another tab holds the recording, so the first free is refused.
      release: vi.fn((): Promise<ReleaseOutcome> =>
        Promise.resolve({ kind: 'refused', reason: 'locked' })
      ),
      win: { showDirectoryPicker: vi.fn(() => Promise.resolve(folder)) },
    });

    await t.actions.refresh();
    await t.actions.matchFolder();
    expect(t.card(keyA)?.zipMatch?.status).toBe('complete');
    expect(t.card(keyA)?.phase).toBe('open');
    expect(t.deps.release).toHaveBeenCalledTimes(1);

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
    expect(t.deps.release).toHaveBeenCalledTimes(1);
    expect(t.card(keyA)?.phase).toBe('open');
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
  // file count), the next free would delete the browser copy while the zip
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

    // The free after the scan is refused as no-metadata.
    expect(release).toHaveBeenCalledTimes(1);
    expect(t.card(keyA)?.phase).toBe('open');

    // User taps Complete zip; prepare runs, then the write fails.
    await t.actions.complete(keyA, 'same-file');
    expect(t.card(keyA)?.phase).toBe('open');
    expect(t.card(keyA)?.zipMatch).toBeNull();

    // No complete match is left for a later free to act on.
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
  // replaced by an older copy that lacks files, a free before the rescan
  // ends would delete the browser copy on the first scan's evidence,
  // losing the missing files.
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
    expect(t.deps.release).not.toHaveBeenCalled();

    hold = null;
    letScanOn();
    await scan;
    expect(t.card(keyA)?.zipMatch).toMatchObject({
      status: 'incomplete',
      fileName: 'a.zip',
    });
    expect(t.card(keyA)?.phase).toBe('open');
    expect(t.deps.release).not.toHaveBeenCalled();
  });

  // Why this test matters: both pickers stay usable while a scan runs. A
  // second pick that the browser refuses must not mark the running scan as
  // settled, or a free would start and delete a browser copy on a match
  // that the still-running scan may overturn; the refusal still shows.
  it('keeps a scan running and frees nothing when another pick fails meanwhile', async () => {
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
    expect(t.deps.release).not.toHaveBeenCalled();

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
      // The free after the first scan is refused, so the card stays listed.
      release: vi.fn((): Promise<ReleaseOutcome> =>
        Promise.resolve({ kind: 'refused', reason: 'locked' })
      ),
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
      // The free after the first scan is refused, so the card stays listed.
      release: vi.fn((): Promise<ReleaseOutcome> =>
        Promise.resolve({ kind: 'refused', reason: 'locked' })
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
 *  of each. `scan(between)` picks the folder: the scan matches both, then
 *  `between` runs (after the scan read the zips, before the free reads
 *  them again), then the free runs. Each recording holds `images` image
 *  files (at least 2). */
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
  let between: (() => unknown) | null = null;
  const t = setup({
    openRecording: vi.fn((ref: { sessionName: string }) =>
      Promise.resolve({
        session: ref.sessionName === A.sessionName ? sessionA : sessionB,
        scenario: null,
      })
    ),
    recallHandle: vi.fn(() => Promise.resolve(null)),
    // The space check right after a finished scan is the seam: the free
    // starts once it answered.
    estimate: vi.fn(async () => {
      const run = between;
      between = null;
      await run?.();
      return { quota: 1e12, usage: 0 };
    }),
    win: { showDirectoryPicker: vi.fn(() => Promise.resolve(zips)) },
  });
  await t.actions.refresh();
  const scan = (then?: () => unknown) => {
    between = then ?? null;
    return t.actions.matchFolder();
  };
  const replaceWithOlderA = async () =>
    zips.setStoredContent('a.zip', (await makeZip(olderA)).slice().buffer);
  /** The zip of A rewritten to hold these extra files too. */
  const rewriteA = async (extra: Record<string, string>) =>
    zips.setStoredContent(
      'a.zip',
      (await makeZip({ ...filesOf('A'), ...extra })).slice().buffer
    );
  /** One more image in the browser copy of A. */
  const growA = async () =>
    ((await sessionA.getDirectoryHandle('images')) as Dir).setStoredContent(
      'frame-999999.jpg',
      'img-A-new'
    );
  return { ...t, zips, sessionA, scan, replaceWithOlderA, rewriteA, growA };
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

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A stored (uncompressed) zip of these files, built by hand: thousands
 *  of entries in a few milliseconds, where a zip writer takes seconds. */
function storedZip(files: readonly (readonly [string, string])[]): ArrayBuffer {
  const enc = new TextEncoder();
  const local: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const [path, text] of files) {
    const name = enc.encode(path);
    const data = enc.encode(text);
    const crc = crc32(data);
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true);
    head.setUint16(4, 20, true);
    head.setUint16(12, 0x21, true);
    head.setUint32(14, crc, true);
    head.setUint32(18, data.length, true);
    head.setUint32(22, data.length, true);
    head.setUint16(26, name.length, true);
    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    entry.setUint16(6, 20, true);
    entry.setUint16(14, 0x21, true);
    entry.setUint32(16, crc, true);
    entry.setUint32(20, data.length, true);
    entry.setUint32(24, data.length, true);
    entry.setUint16(28, name.length, true);
    entry.setUint32(42, offset, true);
    local.push(new Uint8Array(head.buffer), name, data);
    central.push(new Uint8Array(entry.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const centralSize = central.reduce((sum, p) => sum + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  const parts = [...local, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out.buffer;
}

/** `cards` listed recordings of `images` images each, and a folder with a
 *  complete zip of each; `release` as given. */
async function manyFixture(
  cards: number,
  images: number,
  release: UnfinishedSheetDeps['release']
) {
  const { MockOPFSDirectoryHandle } =
    await import('gps-plus-slam-app-framework/test-utils/browser-mocks');
  type Dir = InstanceType<typeof MockOPFSDirectoryHandle>;
  const zips = new MockOPFSDirectoryHandle('Download');
  const sessions = new Map<string, Dir>();
  const entries: {
    scenarioName: string;
    sessionName: string;
    recordedAt: number;
  }[] = [];
  for (let i = 0; i < cards; i++) {
    const name = `recording-${10_000 + i}`;
    const files: [string, string][] = [
      ['session.json', '{"contextTag":"park"}'],
      ['actions/000001.json', `{"id":${i}}`],
    ];
    const session = new MockOPFSDirectoryHandle(name);
    session.setStoredContent('session.json', files[0]![1]);
    (
      (await session.getDirectoryHandle('actions', { create: true })) as Dir
    ).setStoredContent('000001.json', files[1]![1]);
    const imgs = (await session.getDirectoryHandle('images', {
      create: true,
    })) as Dir;
    for (let f = 1; f <= images; f++) {
      const file = `frame-${String(f).padStart(6, '0')}.jpg`;
      imgs.setStoredContent(file, `img-${f}`);
      files.push([`images/${file}`, `img-${f}`]);
    }
    sessions.set(name, session);
    zips.setStoredContent(`${name}.zip`, storedZip(files));
    entries.push({ scenarioName: 'park', sessionName: name, recordedAt: i });
  }
  const t = setup({
    load: vi.fn(() => Promise.resolve({ entries, unlisted: [] })),
    release,
    openRecording: vi.fn((ref: { sessionName: string }) =>
      Promise.resolve({
        session: sessions.get(ref.sessionName)!,
        scenario: null,
      })
    ),
    recallHandle: vi.fn(() => Promise.resolve(null)),
    win: { showDirectoryPicker: vi.fn(() => Promise.resolve(zips)) },
  });
  await t.actions.refresh();
  const keyOf = (i: number) => `scenarios/park/recording-${10_000 + i}`;
  return { ...t, keyOf };
}

/** A release that refuses one recording once as 'locked' (open in another
 *  tab), and releases everything else. */
function releaseLockedOnce(sessionName: string) {
  let refused = false;
  return vi.fn((ref: { sessionName: string }) => {
    const refuse = ref.sessionName === sessionName && !refused;
    refused ||= refuse;
    return Promise.resolve<ReleaseOutcome>(
      refuse ? { kind: 'refused', reason: 'locked' } : { kind: 'released' }
    );
  });
}

describe('a finished scan frees the complete copies by itself', () => {
  // Why this test matters: a phone can hold 96 complete copies of
  // thousands of files each, where reading one copy again takes longer
  // than the read deadline. A deadline over each whole read would cut off
  // the first card and, once passed, end every later read at once, so
  // none would be freed. The deadline must bound a stall, not a slow read
  // that keeps making progress, and every card must be freed, one at a
  // time, with no tap.
  it('frees 96 large complete copies whose reads each outlast the deadline', async () => {
    const cards = 96;
    const images = 2000;
    const perFileMs = 15;
    const releaseMs = 3000;
    expect(images * perFileMs).toBeGreaterThan(RECHECK_TIMEOUT_MS);
    const t = await manyFixture(
      cards,
      images,
      vi.fn(
        (): Promise<ReleaseOutcome> =>
          new Promise((resolve) => {
            setTimeout(() => resolve({ kind: 'released' }), releaseMs);
          })
      )
    );
    const estimate = vi.mocked(t.deps.estimate);
    let restore = (): void => undefined;
    estimate.mockImplementationOnce(async () => {
      restore = await slowFileReads(perFileMs);
      return { quota: 1e12, usage: 0 };
    });
    try {
      await underFakeClock(() => t.actions.matchFolder(), 5000, 5000);
    } finally {
      restore();
    }

    expect(t.deps.release).toHaveBeenCalledTimes(cards);
    expect(t.sheet().cards.every((c) => c.phase === 'done')).toBe(true);
    expect(selectShownCards(t.sheet())).toEqual([]);
    expect(selectAutoFree(t.sheet())).toEqual({
      left: 0,
      freed: cards,
      waiting: 0,
    });
  }, 60_000);

  // Why this test matters: a complete copy needs no tap: once a scan has
  // finished, each one is freed on the proof of its zip read again, and
  // the progress the sheet shows counts down while it runs.
  it('frees each complete copy after a finished scan, on a fresh read', async () => {
    const t = await freeFixture();
    const left: number[] = [];
    vi.mocked(t.deps.release).mockImplementation(() => {
      left.push(selectAutoFree(t.sheet()).left);
      return Promise.resolve({ kind: 'released' });
    });

    await t.scan();

    expect(t.deps.release).toHaveBeenCalledWith(A, {
      kind: 'matched-zip',
      identity: 'same',
      filesChecked: 4,
      filesFound: 4,
      zip: expect.anything(),
    });
    expect(t.deps.release).toHaveBeenCalledTimes(2);
    expect(left).toEqual([2, 1]);
    expect(t.card(keyA)?.phase).toBe('done');
    expect(t.card(keyB)?.phase).toBe('done');
    expect(selectAutoFree(t.sheet())).toEqual({
      left: 0,
      freed: 2,
      waiting: 0,
    });
  });

  // Why this test matters: the zip on the phone can be replaced by an
  // older copy between the scan's read and the free; freeing on the scan's
  // match would delete the files only the browser copy still holds. The
  // card comes back into the list with the new result and the reason, and
  // the other card is freed.
  it('keeps a card listed with its reason when its zip changed after the scan', async () => {
    const t = await freeFixture();

    await t.scan(() => t.replaceWithOlderA());

    expect(t.deps.release).toHaveBeenCalledTimes(1);
    expect(t.deps.release).toHaveBeenCalledWith(B, expect.anything());
    expect(t.card(keyA)?.phase).toBe('open');
    expect(t.card(keyA)?.zipMatch).toMatchObject({
      status: 'incomplete',
      fileName: 'a.zip',
      missingImages: 1,
    });
    expect(t.card(keyA)?.notice?.text).toContain('changed');
    expect(selectShownCards(t.sheet()).map((c) => c.key)).toEqual([keyA]);
    expect(t.card(keyB)?.phase).toBe('done');
  });

  // Why this test matters: a zip deleted after the scan can prove nothing;
  // the browser copy is then the only copy of the recording.
  it('frees nothing when the zip was deleted after the scan', async () => {
    const t = await freeFixture();

    await t.scan(() => t.zips.removeEntry('a.zip'));

    expect(t.deps.release).not.toHaveBeenCalledWith(A, expect.anything());
    expect(t.card(keyA)?.phase).toBe('open');
    expect(t.card(keyA)?.zipMatch?.status).not.toBe('complete');
    expect(t.card(keyA)?.notice?.text).toContain('changed');
  });

  // Why this test matters: a stopped scan has not compared every zip, so
  // its "complete" may rest on a zip a later one would overturn: it frees
  // nothing, and the complete copy waits for the next finished scan.
  it('frees nothing after a cancelled scan', async () => {
    const t = await freeFixture();
    const open = vi.mocked(t.deps.openRecording);
    const answer = open.getMockImplementation()!;
    let reached = (): void => undefined;
    const second = new Promise<void>((resolve) => {
      reached = resolve;
    });
    // The scan matches A, then stops while it opens B.
    open.mockImplementation((ref) => {
      if (ref.sessionName !== B.sessionName) return answer(ref);
      reached();
      return new Promise(() => {});
    });
    const { cardZipMatched } = await import('../state/unfinished-sheet-slice');
    t.store.dispatch(
      cardZipMatched({
        key: keyA,
        match: {
          status: 'complete',
          identity: 'same',
          fileName: 'a.zip',
          zipBytes: 1,
          filesChecked: 4,
          filesFound: 4,
        },
      })
    );

    const scan = t.scan();
    await second;
    t.actions.cancelMatch();
    await scan;

    expect(t.sheet().matchScan?.cancelled).toBe(true);
    expect(t.deps.release).not.toHaveBeenCalled();
    expect(t.card(keyA)?.phase).toBe('open');
    expect(selectAutoFree(t.sheet()).waiting).toBe(1);
  });

  // Why this test matters: a zip that lacks only the bare end marker counts
  // as complete by the matcher's rule; the free reads it by the same rule,
  // so such a zip, unchanged, is still freed, and the notice says what was
  // missing.
  it('frees an end-marker-only match whose zip is unchanged', async () => {
    const t = await freeFixture();
    const actionsDir = (await t.sessionA.getDirectoryHandle(
      'actions'
    )) as typeof t.sessionA;
    // Stop wrote the end marker after the zip was built.
    actionsDir.setStoredContent(
      '000002.json',
      '{"type":"recording/endSession"}'
    );

    await t.scan();

    expect(t.deps.release).toHaveBeenCalledWith(A, {
      kind: 'matched-zip',
      identity: 'same',
      filesChecked: 5,
      filesFound: 4,
      endMarkerOnly: true,
      zip: expect.anything(),
    });
    expect(t.card(keyA)?.phase).toBe('done');
    expect(t.card(keyA)?.notice?.text).toContain('end marker');
    expect(t.card(keyA)?.notice?.text).not.toContain('every file is in');
  });

  // Why this test matters: a "complete" this page has no zip for, none it
  // could read again, proves nothing, so the free keeps the browser copy.
  it('frees nothing on a complete match without a zip to read again', async () => {
    const { cardZipMatched } = await import('../state/unfinished-sheet-slice');
    const t = await freeFixture();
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
    // A cannot be opened in this scan, so it keeps the match it had.
    const open = vi.mocked(t.deps.openRecording);
    const answer = open.getMockImplementation()!;
    open.mockImplementation((ref) =>
      ref.sessionName === A.sessionName ? Promise.resolve(null) : answer(ref)
    );

    await t.scan(() => open.mockImplementation(answer));

    expect(t.deps.release).not.toHaveBeenCalledWith(A, expect.anything());
    expect(t.card(keyA)?.phase).toBe('open');
    expect(t.card(keyA)?.zipMatch?.status).not.toBe('complete');
  });

  // Why this test matters: a release can be refused (the recording gained
  // files, another tab records into it). The card was not freed, so it
  // comes back into the list with the reason, and nothing is deleted.
  it('lists a card whose release was refused, with the reason', async () => {
    const t = await freeFixture();
    vi.mocked(t.deps.release).mockResolvedValue({
      kind: 'refused',
      reason: 'locked',
    });

    await t.scan();

    expect(t.card(keyA)?.phase).toBe('open');
    expect(t.card(keyA)?.notice?.text).toContain('another tab');
    expect(t.card(keyA)?.notice?.text).toContain('next scan');
    expect(selectShownCards(t.sheet()).map((c) => c.key)).toEqual([keyA, keyB]);
  });

  // Why this test matters: a release that throws may already have deleted
  // part of the browser copy. Ending the free with the scan's failure line
  // ("No files were changed") would then be false, and would replace the
  // summary of a scan that finished. The card must stay listed with its
  // own warning (the copy may be partly removed, its zip is complete), the
  // free must go on with the next card, and the summary must stay.
  it('keeps a card whose release throws after a partial delete listed with its own warning, and frees the next', async () => {
    const t = await freeFixture();
    let summary: string | null | undefined;
    vi.mocked(t.deps.release).mockImplementationOnce(async () => {
      summary = t.sheet().matchScan?.notice;
      await t.sessionA.removeEntry('session.json');
      throw new Error('storage failed halfway');
    });

    await t.scan();

    expect(summary).toMatch(/^Checked 2 zips: 2 complete/);
    expect(t.sheet().matchScan?.notice).toBe(summary);
    expect(t.sheet().matchScan?.cancelled).toBe(false);
    expect(t.card(keyA)?.phase).toBe('open');
    expect(t.card(keyA)?.zipMatch?.status).toBe('complete');
    expect(t.card(keyA)?.notice).toEqual({
      kind: 'warn',
      text: expect.stringContaining('may be partly removed'),
    });
    expect(t.card(keyA)?.notice?.text).toContain('a.zip is complete');
    expect(JSON.stringify(t.sheet())).not.toContain('No files were changed');
    expect(t.deps.release).toHaveBeenCalledTimes(2);
    expect(t.card(keyB)?.phase).toBe('done');
    expect(t.sheet().cards.some(isBusy)).toBe(false);
  });

  // Why this test matters: one card whose read always stalls (a cloud
  // copy that never downloads) must not keep the others: with one deadline
  // for the whole run, every card after it was refused unread at once, and
  // with a free after every scan that would repeat on every scan. Each
  // card's read has its own deadline, the stalled card says it was not
  // read in time, and the next free reads it after the others: a second
  // complete card kept open (its first release refused) comes after it in
  // card order, and is still read before it.
  it('frees the other cards when one card always stalls, and reads that one last', async () => {
    const t = await manyFixture(4, 2, releaseLockedOnce('recording-10001'));
    const open = vi.mocked(t.deps.openRecording);
    const answer = open.getMockImplementation()!;
    const stalled = 'recording-10000';
    const estimate = vi.mocked(t.deps.estimate);
    // After the scan read it, the first card's copy never answers again.
    estimate.mockImplementationOnce(() => {
      open.mockImplementation((ref) =>
        ref.sessionName === stalled ? new Promise(() => {}) : answer(ref)
      );
      return Promise.resolve({ quota: 1e12, usage: 0 });
    });

    await underFakeClock(() => t.actions.matchFolder(), 1000);

    const at = (i: number) => t.card(t.keyOf(i));
    expect(t.deps.release).toHaveBeenCalledTimes(3);
    expect([0, 1, 2, 3].map((i) => at(i)?.phase)).toEqual([
      'open',
      'open',
      'done',
      'done',
    ]);
    expect(at(0)?.zipMatch?.status).toBe('complete');
    expect(at(0)?.notice?.text).toContain('was not read in time');
    expect(at(1)?.notice?.text).toContain('another tab');

    // The next scan's free reads the card that answered before the cut-off
    // one, though the cut-off one comes first in card order.
    const freeOpened: string[] = [];
    open.mockImplementation((ref) => {
      const key = `scenarios/park/${ref.sessionName}`;
      if (t.card(key)?.phase === 'deleting') freeOpened.push(ref.sessionName);
      return answer(ref);
    });
    await t.actions.matchFolder();
    expect(freeOpened).toEqual(['recording-10001', stalled]);
    expect([0, 1].map((i) => at(i)?.phase)).toEqual(['done', 'done']);
  });

  // Why this test matters: a read that never answers must not keep its card
  // `deleting` for good, which disables every button on the blocking sheet;
  // it frees nothing and the card opens again within its own deadline,
  // keeping the match it had, since nothing new is known.
  it('opens each card again within its own deadline when its read never answers', async () => {
    const t = await freeFixture();
    const open = vi.mocked(t.deps.openRecording);
    vi.useFakeTimers();
    try {
      const freeing = t.scan(() =>
        open.mockImplementation(() => new Promise(() => {}))
      );
      await vi.waitFor(() => expect(t.card(keyA)?.phase).toBe('deleting'));
      await vi.advanceTimersByTimeAsync(RECHECK_TIMEOUT_MS);
      expect(t.card(keyA)?.phase).toBe('open');
      expect(t.card(keyB)?.phase).toBe('deleting');
      await vi.advanceTimersByTimeAsync(RECHECK_TIMEOUT_MS);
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
    expect(t.card(keyA)?.notice?.text).toContain('was not read in time');
    expect(t.card(keyA)?.notice?.text).toContain('next scan');
  });

  // Why this test matters: reading a large recording again reads every
  // file of its browser copy, which on a slow phone can take longer than
  // the deadline while it never stops making progress. Cutting it off would
  // refuse that recording every time. The cases sweep the time one file
  // read takes: the deadline holds off as long as the matcher reports
  // progress (every 25 files) within it, and a read slower than that still
  // refuses, keeping its match.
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
      let restore = (): void => undefined;
      try {
        await underFakeClock(
          () =>
            t.scan(async () => {
              restore = await slowFileReads(perFileMs);
            }),
          perFileMs,
          5000
        );
      } finally {
        restore();
      }

      expect(t.card(keyA)?.phase).toBe(freed ? 'done' : 'open');
      expect(t.card(keyA)?.zipMatch?.status).toBe('complete');
      expect(t.deps.release).toHaveBeenCalledTimes(freed ? 2 : 0);
      const zip: unknown = expect.anything();
      expect(vi.mocked(t.deps.release).mock.calls[0]).toEqual(
        freed
          ? [
              A,
              {
                kind: 'matched-zip',
                identity: 'same',
                filesChecked: images + 2,
                filesFound: images + 2,
                zip,
              },
            ]
          : undefined
      );
    }
  );

  // Why this test matters: deleting a browser copy (a folder walk, then a
  // recursive delete) can take longer than the deadline. The deadline
  // bounds the reads only; were it left running through a release, it
  // would cut off the next card's read although no read stalled.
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

    await underFakeClock(() => t.scan(), 1000);

    expect(t.deps.release).toHaveBeenCalledTimes(2);
    expect(t.card(keyA)?.phase).toBe('done');
    expect(t.card(keyB)?.phase).toBe('done');
  });

  // Why this test matters: a card whose read was cut off learned nothing
  // new about its zip, so it keeps its match, and the next finished scan
  // frees it (still safe: every free reads the zip again first). A card
  // whose read did answer takes the new result, also a worse one.
  it('keeps the match of a cut-off card, takes the new result of one that answered, and frees the cut-off one after the next scan', async () => {
    const t = await freeFixture();
    const open = vi.mocked(t.deps.openRecording);
    const answer = open.getMockImplementation()!;

    await underFakeClock(
      () =>
        t.scan(async () => {
          await t.replaceWithOlderA();
          open.mockImplementation((ref) =>
            ref.sessionName === B.sessionName
              ? new Promise(() => {})
              : answer(ref)
          );
        }),
      1000
    );

    expect(t.deps.release).not.toHaveBeenCalled();
    expect(t.card(keyA)?.phase).toBe('open');
    expect(t.card(keyA)?.zipMatch?.status).toBe('incomplete');
    expect(t.card(keyB)?.phase).toBe('open');
    expect(t.card(keyB)?.zipMatch?.status).toBe('complete');

    open.mockImplementation(answer);
    await t.scan();

    expect(t.deps.release).toHaveBeenCalledTimes(1);
    expect(t.deps.release).toHaveBeenCalledWith(B, expect.anything());
    expect(t.card(keyB)?.phase).toBe('done');
    expect(t.card(keyA)?.phase).toBe('open');
  });

  // Why this test matters: the release proof must describe the zip as it
  // is now, not as the scan saw it. Here the recording gained a file after
  // the scan and the zip was rewritten to hold it too, so the scan's
  // counts (4 of 4) and the fresh read's (5 of 5) differ.
  it('builds the release proof from the fresh read, not from the scan', async () => {
    const t = await freeFixture();

    await t.scan(async () => {
      expect(t.card(keyA)?.zipMatch).toMatchObject({
        filesChecked: 4,
        filesFound: 4,
      });
      await t.growA();
      await t.rewriteA({ 'images/frame-999999.jpg': 'img-A-new' });
    });

    expect(t.deps.release).toHaveBeenCalledWith(A, {
      kind: 'matched-zip',
      identity: 'same',
      filesChecked: 5,
      filesFound: 5,
      zip: expect.anything(),
    });
    expect(t.card(keyA)?.phase).toBe('done');
  });

  // Why this test matters: when the zip is untouched but the browser copy
  // gained files after the scan, telling the user the zip changed sends
  // them to pick a zip that is fine; the notice must name what happened.
  it('says the recording gained files when the browser copy grew after the scan', async () => {
    const t = await freeFixture();

    await t.scan(() => t.growA());

    expect(t.deps.release).not.toHaveBeenCalledWith(A, expect.anything());
    expect(t.card(keyA)?.phase).toBe('open');
    expect(t.card(keyA)?.zipMatch?.status).toBe('incomplete');
    expect(t.card(keyA)?.notice?.text).toContain('gained files');
  });
});

/** A release that answers only when `finish()` is called; `started`
 *  settles once it was called. */
function heldRelease() {
  let finish = (): void => undefined;
  let reached = (): void => undefined;
  const started = new Promise<void>((resolve) => {
    reached = resolve;
  });
  const release = (): Promise<ReleaseOutcome> =>
    new Promise((resolve) => {
      finish = () => resolve({ kind: 'released' });
      reached();
    });
  return { release, started, finish: () => finish() };
}

describe('the free of complete copies can be stopped and is never left waiting', () => {
  // Why this test matters: the free starts by itself and holds every other
  // button off until its last card, which on a slow phone can take very
  // long, with a reload the only way out. Stop must end it at once (a
  // release already started finishes), release no further card and give
  // the buttons back; the cards it never reached wait, hidden, for the
  // next finished scan. The cases sweep the card Stop is tapped on: the
  // first, a middle and the last one (where nothing is left to stop).
  it.each([0, 1, 4])(
    'stops a long free at once, lets a started release finish and gives the buttons back (Stop on card %i)',
    async (stopAt) => {
      const count = 5;
      let stop = (): void => undefined;
      const release = vi.fn((ref: { sessionName: string }) => {
        if (ref.sessionName === `recording-${10000 + stopAt}`) stop();
        return Promise.resolve<ReleaseOutcome>({ kind: 'released' });
      });
      const t = await manyFixture(count, 2, release);
      stop = () => t.actions.stopFree();

      await t.actions.matchFolder();

      const freed = stopAt + 1;
      const indexes = [...Array(count).keys()];
      expect(release).toHaveBeenCalledTimes(freed);
      expect(indexes.map((i) => t.card(t.keyOf(i))?.phase)).toEqual(
        indexes.map((i) => (i < freed ? 'done' : 'open'))
      );
      expect(t.sheet().cards.some(isBusy)).toBe(false);
      expect(t.sheet().autoFreeStatus).toBeNull();
      expect(
        indexes.slice(freed).map((i) => t.card(t.keyOf(i))?.notice)
      ).toEqual(indexes.slice(freed).map(() => null));
      expect(selectShownCards(t.sheet())).toEqual([]);
      expect(selectAutoFree(t.sheet())).toEqual({
        left: 0,
        freed,
        waiting: count - freed,
      });
    }
  );

  // Why this test matters: a release is a folder walk and a recursive
  // delete; cut off halfway it would leave a browser copy half deleted.
  // Stop tapped while a release runs lets it finish, and its card is freed
  // completely.
  it('lets a release already started finish when Stop is tapped', async () => {
    const t = await freeFixture();
    const held = heldRelease();
    vi.mocked(t.deps.release).mockImplementationOnce(held.release);

    const scan = t.scan();
    await held.started;
    t.actions.stopFree();
    expect(t.card(keyA)?.phase).toBe('deleting');
    held.finish();
    await scan;

    expect(t.deps.release).toHaveBeenCalledTimes(1);
    expect(t.card(keyA)?.phase).toBe('done');
    expect(t.card(keyA)?.notice?.text).toContain('Browser copy freed');
    expect(t.card(keyB)?.phase).toBe('open');
    expect(t.sheet().cards.some(isBusy)).toBe(false);
  });

  // Why this test matters: before it deletes, a release may compare hundreds
  // of megabytes. Stop must end that as it ends the read before it: nothing
  // freed, no word on the card, and the next scan tries again.
  it('ends the comparison of a release when Stop is tapped', async () => {
    const t = await freeFixture();
    let comparing = (): void => undefined;
    const started = new Promise<void>((resolve) => {
      comparing = resolve;
    });
    let shownBytes = 0;
    vi.mocked(t.deps.release).mockImplementationOnce(async (_ref, proof) => {
      const zip = zipShownBy(proof);
      shownBytes = (await zip.file()).size;
      zip.onStep?.();
      comparing();
      await new Promise((stopped) => {
        zip.signal?.addEventListener('abort', stopped);
      });
      return { kind: 'refused', reason: 'not-compared' };
    });

    const scan = t.scan();
    await started;
    t.actions.stopFree();
    await scan;

    expect(shownBytes).toBeGreaterThan(0);
    expect(t.deps.release).toHaveBeenCalledTimes(1);
    expect(t.card(keyA)).toMatchObject({ phase: 'open', notice: null });
    expect(t.card(keyB)?.phase).toBe('open');
    expect(t.sheet().autoFreeStatus).toBeNull();
  });

  // Why this test matters: no release may run while a scan runs. A picker
  // opened during one scan can be confirmed after that scan's free began; a
  // scan started then would run beside the releases, and its own free
  // would be refused. The pick is refused with the reason, as the disabled
  // pick buttons would, and the free goes on.
  it.each(['matchFolder', 'matchFiles'] as const)(
    'starts no scan from a pick that resolves during a free (%s)',
    async (pick) => {
      const t = await freeFixture();
      Object.assign(t.deps.win, {
        showOpenFilePicker: vi.fn(() =>
          Promise.resolve([{ kind: 'file', name: 'c.zip' } as never])
        ),
      });
      const held = heldRelease();
      vi.mocked(t.deps.release).mockImplementationOnce(held.release);

      const scan = t.scan();
      await held.started;
      const opens = vi.mocked(t.deps.openRecording).mock.calls.length;
      await t.actions[pick]();

      expect(t.sheet().matchScan?.running).toBe(false);
      expect(selectBusyPickNotice(t.sheet())).toContain(
        'Complete copies are still being freed, so no scan was started.'
      );
      expect(vi.mocked(t.deps.openRecording).mock.calls.length).toBe(opens);

      held.finish();
      await scan;
      expect(t.deps.release).toHaveBeenCalledTimes(2);
      expect(t.card(keyA)?.phase).toBe('done');
      expect(t.card(keyB)?.phase).toBe('done');
      // The free ended: the refusal no longer holds, so it is gone.
      expect(selectBusyPickNotice(t.sheet())).toBeNull();
    }
  );

  // Why this test matters: a write started between a scan and its free
  // (while the free space is read) makes the free refuse, since one attempt
  // runs at a time. The complete copies must then be freed once the write
  // settles, each still on a fresh read, instead of waiting for a scan the
  // user may never start.
  it('frees the complete copies once a write that held the free off settles', async () => {
    const t = await freeFixture();
    let finishWrite = (): void => undefined;
    vi.mocked(t.deps.complete).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishWrite = () => resolve(written());
        })
    );
    let writing: Promise<void> = Promise.resolve();

    await t.scan(() => {
      writing = t.actions.complete(keyA, 'same-file');
    });
    await vi.waitFor(() => expect(t.deps.complete).toHaveBeenCalled());
    expect(t.card(keyA)?.phase).toBe('writing');
    expect(t.card(keyB)?.phase).toBe('open');
    expect(t.deps.release).not.toHaveBeenCalled();
    expect(t.sheet().autoFreeStatus).toBe('deferred');

    finishWrite();
    await writing;

    expect(t.card(keyA)?.phase).toBe('done');
    expect(t.deps.release).toHaveBeenCalledWith(B, {
      kind: 'matched-zip',
      identity: 'same',
      filesChecked: 4,
      filesFound: 4,
      zip: expect.anything(),
    });
    expect(t.card(keyB)?.phase).toBe('done');
    expect(t.sheet().autoFreeStatus).toBeNull();
  });

  // Why this test matters: a loss confirmed while the free space is read
  // between a scan and its free holds the free off like a write does; the
  // complete copy must be freed once the loss settles, not after a scan
  // the user may never start.
  it('frees the complete copies once a loss that held the free off settles', async () => {
    const t = await freeFixture();
    const held = heldRelease();
    vi.mocked(t.deps.release).mockImplementationOnce(held.release);
    let losing: Promise<void> = Promise.resolve();

    await t.scan(() => {
      t.actions.askLoss([keyA]);
      losing = t.actions.confirmLoss();
    });
    await held.started;
    expect(t.card(keyA)?.phase).toBe('deleting');
    expect(t.card(keyB)?.phase).toBe('open');
    expect(t.sheet().autoFreeStatus).toBe('deferred');

    held.finish();
    await losing;

    expect(t.card(keyA)?.phase).toBe('lost');
    expect(t.deps.release).toHaveBeenLastCalledWith(
      B,
      expect.objectContaining({ kind: 'matched-zip' })
    );
    expect(t.card(keyB)?.phase).toBe('done');
  });

  // Why this test matters: while "Complete all" still has a card to do its
  // guide is open, and a free beside it would disable the pick the guide
  // asks for. The held-off free waits until the guide is left, and then
  // runs: neither earlier, nor never.
  it('runs a held-off free only once the "Complete all" guide is left', async () => {
    const t = await freeFixture();
    let finishWrite = (): void => undefined;
    vi.mocked(t.deps.complete).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishWrite = () => resolve(written());
        })
    );
    let writing: Promise<void> = Promise.resolve();
    // "Complete all" has B still to do once A is written.
    await t.scan(() => {
      t.store.dispatch(queueStarted([keyA, keyB]));
      writing = t.actions.complete(keyA, 'same-file');
    });
    await vi.waitFor(() => expect(t.deps.complete).toHaveBeenCalled());
    expect(t.sheet().autoFreeStatus).toBe('deferred');

    finishWrite();
    await writing;
    expect(t.card(keyA)?.phase).toBe('done');
    expect(t.sheet().queue).not.toBeNull();
    expect(t.sheet().dialog?.kind).toBe('guide');
    expect(t.card(keyB)?.phase).toBe('open');
    expect(t.deps.release).toHaveBeenCalledTimes(1);

    t.actions.closeGuide();
    await vi.waitFor(() => expect(t.card(keyB)?.phase).toBe('done'));
    expect(t.deps.release).toHaveBeenLastCalledWith(
      B,
      expect.objectContaining({ kind: 'matched-zip' })
    );
  });

  // Why this test matters: a picker opened before a write started can
  // resolve while it runs; a scan then would read zips beside the write.
  // The pick starts no scan and says that a write runs (not a free), and
  // the sentence goes once the write ends.
  it('starts no scan from a pick that resolves during a write', async () => {
    const t = await freeFixture();
    let finishWrite = (): void => undefined;
    vi.mocked(t.deps.complete).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishWrite = () => resolve(written());
        })
    );
    const writing = t.actions.complete(keyA, 'same-file');
    await vi.waitFor(() => expect(t.deps.complete).toHaveBeenCalled());
    const opens = vi.mocked(t.deps.openRecording).mock.calls.length;

    await t.actions.matchFolder();

    expect(t.sheet().matchScan).toBeNull();
    expect(vi.mocked(t.deps.openRecording).mock.calls.length).toBe(opens);
    expect(selectBusyPickNotice(t.sheet())).toBe(
      'A zip is still being written or a browser copy deleted, so no scan was started. Pick again once that is done.'
    );
    finishWrite();
    await writing;
    expect(selectBusyPickNotice(t.sheet())).toBeNull();
  });

  // Why this test matters: Stop is there for a free stuck on a slow or
  // stalled read. Waiting out that read's deadline first would make Stop
  // look broken; the read is read-only, so cutting it short loses nothing,
  // and a card whose read Stop broke off is freed by no one: it waits for
  // the next free like the cards not reached, without a "not read in time"
  // notice it did not earn.
  it('cuts the read of the card in progress short on Stop, releasing nothing', async () => {
    const t = await freeFixture();
    const open = vi.mocked(t.deps.openRecording);
    const answer = open.getMockImplementation()!;
    let reading = (): void => undefined;
    const readStarted = new Promise<void>((resolve) => {
      reading = resolve;
    });
    vi.useFakeTimers();
    try {
      let settled = false;
      const freeing = t
        .scan(() =>
          open.mockImplementation((ref) => {
            if (
              t.card(`scenarios/park/${ref.sessionName}`)?.phase !== 'deleting'
            ) {
              return answer(ref);
            }
            reading();
            return new Promise(() => {});
          })
        )
        .finally(() => {
          settled = true;
        });
      await readStarted;
      t.actions.stopFree();
      // Far less than the read deadline.
      await vi.advanceTimersByTimeAsync(10);
      expect(settled).toBe(true);
      await freeing;
    } finally {
      vi.useRealTimers();
    }

    expect(t.deps.release).not.toHaveBeenCalled();
    expect([t.card(keyA)?.phase, t.card(keyB)?.phase]).toEqual([
      'open',
      'open',
    ]);
    expect(t.card(keyA)?.notice).toBeNull();
    expect(t.card(keyA)?.zipMatch?.status).toBe('complete');
    expect(t.sheet().autoFreeStatus).toBeNull();
    expect(selectAutoFree(t.sheet())).toEqual({
      left: 0,
      freed: 0,
      waiting: 2,
    });
    // A tap is no evidence of a stall: the next free reads A in its place.
    open.mockImplementation(answer);
    expect(await nextFreeOrder(t)).toEqual([A.sessionName, B.sessionName]);
  });

  // Why this test matters: Stop must also end the free at once while the
  // zip itself is read (a picked file on a cloud drive that never
  // downloads), not only while the browser copy is opened; otherwise Stop
  // waits out the read deadline there. The card frees nothing, gets no
  // notice, and is not read last next time, since Stop says nothing about
  // a stall.
  it('cuts the zip inspection of the card in progress short on Stop, releasing nothing', async () => {
    const t = await freeFixture();
    const { MockOPFSFileHandle } =
      await import('gps-plus-slam-app-framework/test-utils/browser-mocks');
    const read = MockOPFSFileHandle.prototype.getFile;
    let reading = (): void => undefined;
    const readStarted = new Promise<void>((resolve) => {
      reading = resolve;
    });
    const spy = vi.spyOn(MockOPFSFileHandle.prototype, 'getFile');
    vi.useFakeTimers();
    try {
      let settled = false;
      // After the scan read it, the free's read of a.zip never answers.
      const freeing = t
        .scan(() =>
          spy.mockImplementation(function (
            this: InstanceType<typeof MockOPFSFileHandle>
          ) {
            if (this.name !== 'a.zip') return read.call(this);
            reading();
            return new Promise<File>(() => {});
          })
        )
        .finally(() => {
          settled = true;
        });
      await readStarted;
      expect(vi.mocked(t.deps.openRecording)).toHaveBeenLastCalledWith(A);
      t.actions.stopFree();
      // Far less than the read deadline.
      await vi.advanceTimersByTimeAsync(10);
      expect(settled).toBe(true);
      await freeing;
    } finally {
      vi.useRealTimers();
      spy.mockRestore();
    }

    expect(t.deps.release).not.toHaveBeenCalled();
    expect([t.card(keyA)?.phase, t.card(keyB)?.phase]).toEqual([
      'open',
      'open',
    ]);
    expect(t.card(keyA)?.notice).toBeNull();
    expect(t.card(keyA)?.zipMatch?.status).toBe('complete');
    expect(t.sheet().autoFreeStatus).toBeNull();
    expect(selectAutoFree(t.sheet()).waiting).toBe(2);
    expect(await nextFreeOrder(t)).toEqual([A.sessionName, B.sessionName]);
  });
});

/** Runs one more scan of the free fixture with every read answering and
 *  returns the recordings its free read, in order; each is then freed. */
async function nextFreeOrder(
  t: Awaited<ReturnType<typeof freeFixture>>
): Promise<string[]> {
  const open = vi.mocked(t.deps.openRecording);
  const answer = open.getMockImplementation()!;
  const order: string[] = [];
  open.mockImplementation((ref) => {
    if (t.card(`scenarios/park/${ref.sessionName}`)?.phase === 'deleting') {
      order.push(ref.sessionName);
    }
    return answer(ref);
  });
  await t.scan();
  expect([t.card(keyA)?.phase, t.card(keyB)?.phase]).toEqual(['done', 'done']);
  return order;
}

describe('Cancel settles a scan at once', () => {
  // Why this test matters: Cancel must settle a scan at once. A session
  // open that never answers otherwise keeps the scan running, and with it
  // the free of complete copies held off until a reload.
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

/** The text a card of the free shows once its release was cut short
 *  after the mark. */
const PARTLY_RELEASED =
  'The zip is complete in a.zip. Part of the browser copy may already be removed; the rest is removed the next time the recorder checks for incomplete zips.';

/** One listed recording in a fake browser storage, loaded and released by
 *  the real `loadUnfinished` and `releaseUnfinished`; its zip write is
 *  verified. `list` changes the list store the release uses. */
async function realStorageFixture(
  list: (store: PendingExportStore) => PendingExportStore = (store) => store,
  over: Partial<UnfinishedSheetDeps> = {}
) {
  const { MockOPFSDirectoryHandle } =
    await import('gps-plus-slam-app-framework/test-utils/browser-mocks');
  type Dir = InstanceType<typeof MockOPFSDirectoryHandle>;
  const sub = async (parent: Dir, name: string) =>
    (await parent.getDirectoryHandle(name, { create: true })) as Dir;
  const appDir = new MockOPFSDirectoryHandle('gps-plus-slam');
  const scenario = await sub(await sub(appDir, 'scenarios'), 'park');
  const ref = {
    scenarioName: 'park',
    sessionName: 'recording-2026-01-02_10-00-00utc',
  };
  const session = await sub(scenario, ref.sessionName);
  session.setStoredContent('session.json', '{"contextTag":"park"}');
  (await sub(session, 'actions')).setStoredContent('000001.json', '{"n":1}');
  const store = createPendingExportStore(() => Promise.resolve(appDir));
  await store.add({ ...ref, recordedAt: 5, fileName: 'a.zip' });
  const storage: UnfinishedDeps = {
    appDir: () => Promise.resolve(appDir),
    list: list(store),
    locks: undefined,
    ownLockKeys: () => new Set(),
    handles: {
      remember: vi.fn(() => Promise.resolve()),
      recall: vi.fn(() => Promise.resolve(null)),
      forget: vi.fn(() => Promise.resolve()),
    },
    isCurrentSession: () => false,
    resetSessionHandles: () => undefined,
    isRecordingActive: () => false,
  };
  const t = setup({
    load: () => loadUnfinished({ ...storage, list: store }),
    release: (r, proof) => releaseUnfinished(r, proof, storage),
    openRecording: vi.fn(() => Promise.resolve({ session, scenario })),
    complete: vi.fn(() => Promise.resolve(written({ filesInZip: 2 }))),
    ...over,
  });
  await t.actions.refresh();
  const key = `scenarios/park/${ref.sessionName}`;
  const folderGone = () =>
    scenario.getDirectoryHandle(ref.sessionName).then(
      () => false,
      () => true
    );
  return { ...t, key, store, scenario, session, ref, folderGone };
}

describe('a release that fails says what really happened', () => {
  // Why this test matters: once the entry is marked released, a delete
  // that fails partway has already removed part of the browser copy, and
  // the next load deletes the rest. Saying the copy "was kept" and is
  // tried again would be false twice: the card must say the zip is
  // complete and the rest goes at the next check, and that check must
  // really remove it.
  it('says the rest goes at the next check when the delete fails after the mark', async () => {
    const t = await realStorageFixture();
    const removeEntry = vi
      .spyOn(t.scenario, 'removeEntry')
      .mockImplementationOnce(async () => {
        await t.session.removeEntry('session.json');
        throw new Error('storage failed halfway');
      });

    await t.actions.complete(t.key, 'same-file');

    expect(t.card(t.key)?.phase).toBe('done');
    expect(t.card(t.key)?.notice).toEqual({
      kind: 'warn',
      text: 'Zip complete: a.zip, with all 3 images. Part of the browser copy may already be removed; the rest is removed the next time the recorder checks for incomplete zips.',
    });
    expect(t.card(t.key)?.notice?.text).not.toContain('was kept');
    expect(t.card(t.key)?.notice?.text).not.toContain(ZIP_UNCHANGED);
    expect(await t.folderGone()).toBe(false);

    removeEntry.mockRestore();
    await t.actions.refresh();
    expect(await t.folderGone()).toBe(true);
    expect(await t.store.list()).toEqual([]);
  });

  // Why this test matters: the advice about the zips on the phone does not
  // depend on whether the browser copy's delete finished. A new file
  // written without the old zip's QR, point and log files must still say
  // to keep both (or that the old zip was overwritten), or a user who then
  // deletes the old zip loses those files for good.
  it.each([
    {
      fileName: 'a (1).zip',
      advice:
        'Complete zip saved as a (1).zip. Keep both: the old a.zip also holds the QR, point and log files the new one lacks.',
    },
    {
      fileName: 'a.zip',
      advice:
        'Complete zip saved as a.zip, over the old a.zip: its QR, point and log files are gone.',
    },
  ])(
    'keeps the zip advice of a new file when its release is cut short after the mark ($fileName)',
    async ({ fileName, advice }) => {
      const t = setup({
        complete: vi.fn(() =>
          Promise.resolve(written({ fileName, carriedOver: false }))
        ),
        release: vi.fn((): Promise<ReleaseOutcome> =>
          Promise.resolve({ kind: 'interrupted' })
        ),
      });
      await t.actions.refresh();

      await t.actions.complete(keyA, 'new-file');

      expect(t.card(keyA)).toMatchObject({
        phase: 'done',
        notice: {
          kind: 'warn',
          text: `${advice} Part of the browser copy may already be removed; the rest is removed the next time the recorder checks for incomplete zips.`,
        },
      });
    }
  );

  // Why this test matters: a failure before the mark deletes nothing, so
  // the copy really was kept and trying again is right: that text stays.
  it('still says the copy was kept when the failure comes before the mark', async () => {
    const t = await realStorageFixture((store) => ({
      ...store,
      markReleased: () => Promise.reject(new Error('list not saved')),
    }));

    await t.actions.complete(t.key, 'same-file');

    expect(t.card(t.key)?.phase).toBe('open');
    expect(t.card(t.key)?.notice?.text).toBe(
      'The zip is complete in a.zip, but the browser copy was kept: the browser storage refused. Try again.'
    );
    expect(await t.folderGone()).toBe(false);
    expect(await t.session.getFileHandle('session.json')).toBeDefined();
  });

  // Why this test matters: the free after a scan meets the same failure.
  // A card listed under "copy kept" with "tried again after the next scan"
  // would be false; the release is committed, so the card counts as freed
  // with the true text, and the free goes on with the next card.
  it('counts a free cut short after the mark as freed, with the true text', async () => {
    const t = await freeFixture();
    vi.mocked(t.deps.release).mockResolvedValueOnce({ kind: 'interrupted' });

    await t.scan();

    expect(t.card(keyA)).toMatchObject({
      phase: 'done',
      notice: { kind: 'warn', text: PARTLY_RELEASED },
    });
    expect(t.card(keyB)?.phase).toBe('done');
    expect(selectAutoFree(t.sheet())).toEqual({
      left: 0,
      freed: 2,
      waiting: 0,
    });
  });

  // Why this test matters: the same free over the real list store and
  // release: a delete that fails partway after the mark still counts the
  // card as freed (it leaves the list), and the next check really removes
  // the rest of the browser copy.
  it('frees a card whose real release is cut short after the mark, and the next check removes the rest', async () => {
    const { BlobWriter, TextReader, ZipWriter } =
      await import('@zip.js/zip.js');
    const { MockOPFSDirectoryHandle } =
      await import('gps-plus-slam-app-framework/test-utils/browser-mocks');
    const w = new ZipWriter(new BlobWriter('application/zip'), { level: 0 });
    await w.add('session.json', new TextReader('{"contextTag":"park"}'));
    await w.add('actions/000001.json', new TextReader('{"n":1}'));
    const zips = new MockOPFSDirectoryHandle('Download');
    zips.setStoredContent(
      'a.zip',
      new Uint8Array(await (await w.close()).arrayBuffer()).slice().buffer
    );
    const t = await realStorageFixture(undefined, {
      win: { showDirectoryPicker: vi.fn(() => Promise.resolve(zips)) },
    });
    const removeEntry = vi
      .spyOn(t.scenario, 'removeEntry')
      .mockImplementationOnce(async () => {
        await t.session.removeEntry('session.json');
        throw new Error('storage failed halfway');
      });

    await t.actions.matchFolder();

    expect(t.card(t.key)).toMatchObject({
      phase: 'done',
      notice: { kind: 'warn', text: PARTLY_RELEASED },
    });
    expect(selectShownCards(t.sheet())).toEqual([]);
    expect(selectAutoFree(t.sheet())).toEqual({
      left: 0,
      freed: 1,
      waiting: 0,
    });
    expect(await t.folderGone()).toBe(false);

    removeEntry.mockRestore();
    await t.actions.refresh();
    expect(await t.folderGone()).toBe(true);
    expect(await t.store.list()).toEqual([]);
  });

  // Why this test matters: a confirmed loss cut short after the mark is
  // still a loss the next check finishes; "Nothing was lost; try again"
  // would be false, and "the browser copy is deleted" not yet true.
  it('settles a loss cut short after the mark as lost, with the true text', async () => {
    const t = setup({
      release: vi.fn((): Promise<ReleaseOutcome> =>
        Promise.resolve({ kind: 'interrupted' })
      ),
    });
    await t.actions.refresh();
    t.actions.askLoss([keyA]);

    await t.actions.confirmLoss();

    expect(t.card(keyA)).toMatchObject({
      phase: 'lost',
      notice: {
        kind: 'gone',
        text: 'Loss accepted. Part of the browser copy may already be removed; the rest is removed the next time the recorder checks for incomplete zips. The zip on your phone stays as it was, incomplete.',
      },
    });
  });
});

/** The warning a written card adds when its release dep rejects. */
const RELEASE_REJECTED =
  'Freeing the browser copy failed, so it may be partly removed: keep a.zip, and use Accept loss to delete the rest.';

describe('a release dep that rejects (a broken contract)', () => {
  // Why this test matters: `releaseUnfinished` never rejects, but a dep
  // that does must not end in the write's failure line: the zip was
  // written and verified, so "The zip on your phone is unchanged" would be
  // false, and part of the browser copy may be gone.
  it('says the zip is complete when the release after a verified write rejects', async () => {
    const t = setup({
      release: vi.fn(() => Promise.reject(new Error('broken dep'))),
    });
    await t.actions.refresh();

    await t.actions.complete(keyA, 'same-file');

    expect(t.card(keyA)?.phase).toBe('open');
    expect(t.card(keyA)?.notice).toEqual({
      kind: 'warn',
      text: `Zip complete: a.zip, with all 3 images. ${RELEASE_REJECTED}`,
    });
    expect(t.card(keyA)?.notice?.text).not.toContain(ZIP_UNCHANGED);
    expect(t.sheet().cards.some(isBusy)).toBe(false);
  });

  // Why this test matters: the advice about the zips on the phone does not
  // depend on how the release ended. A new file written without the old
  // zip's QR, point and log files must still say to keep both (or that the
  // old zip was overwritten) when the release then rejects, or a user who
  // deletes the old zip loses those files for good.
  it.each([
    {
      fileName: 'a (1).zip',
      advice:
        'Complete zip saved as a (1).zip. Keep both: the old a.zip also holds the QR, point and log files the new one lacks.',
    },
    {
      fileName: 'a.zip',
      advice:
        'Complete zip saved as a.zip, over the old a.zip: its QR, point and log files are gone.',
    },
  ])(
    'keeps the zip advice of a new file when its release rejects ($fileName)',
    async ({ fileName, advice }) => {
      const t = setup({
        complete: vi.fn(() =>
          Promise.resolve(written({ fileName, carriedOver: false }))
        ),
        release: vi.fn(() => Promise.reject(new Error('broken dep'))),
      });
      await t.actions.refresh();

      await t.actions.complete(keyA, 'new-file');

      expect(t.card(keyA)).toMatchObject({
        phase: 'open',
        notice: {
          kind: 'warn',
          text: `${advice} Freeing the browser copy failed, so it may be partly removed: keep ${fileName}, and use Accept loss to delete the rest.`,
        },
      });
    }
  );

  // Why this test matters: a confirmed loss whose release rejects must not
  // reject the action or leave a card `deleting`, which turns every button
  // off until a reload; the cards after it are still released.
  it('opens the card again and goes on when a loss release rejects', async () => {
    const t = setup({
      release: vi
        .fn<UnfinishedSheetDeps['release']>()
        .mockRejectedValueOnce(new Error('broken dep'))
        .mockResolvedValueOnce({ kind: 'released' }),
    });
    await t.actions.refresh();
    t.actions.askLoss([]);

    await expect(t.actions.confirmLoss()).resolves.toBeUndefined();

    expect(t.card(keyA)).toMatchObject({
      phase: 'open',
      notice: {
        kind: 'err',
        text: 'Deleting the browser copy failed, so it may be partly removed. Try again.',
      },
    });
    expect(t.card(keyB)?.phase).toBe('lost');
    expect(t.sheet().cards.some(isBusy)).toBe(false);
    expect(t.deps.release).toHaveBeenCalledTimes(2);
  });
});
