/**
 * Random sequences of recordings, completions, accepted losses, crashes,
 * locks and reloads over the fake OPFS. The one invariant that matters:
 * a recording's folder disappears only after a complete zip of THAT
 * recording reached a picked file with its size read back equal, or after
 * the user confirmed its loss; and nothing beside the session folders
 * (refPoints/, the Tour Viewer's folder, other files) ever changes.
 */

import { describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import {
  MockOPFSDirectoryHandle,
  MockOPFSFileHandle,
} from 'gps-plus-slam-app-framework/test-utils/browser-mocks';
import { createPendingExportStore } from '../storage/pending-exports';
import { SESSION_LOCK_PREFIX } from '../storage/session-folders';
import { completeZip, type CompleteOutcome } from './complete-zip';
import {
  loadUnfinished,
  releaseUnfinished,
  type UnfinishedDeps,
} from './unfinished-recordings';

type Op =
  | { readonly k: 'start'; readonly flat: boolean; readonly locked: boolean }
  | {
      readonly k: 'complete';
      readonly i: number;
      readonly mode: 'ok' | 'truncated' | 'garbled' | 'wrong-file';
      /** A killed recording: session.json is rebuilt in `prepare`. */
      readonly rebuild: boolean;
    }
  | { readonly k: 'loss'; readonly i: number }
  | {
      readonly k: 'crash';
      readonly i: number;
      readonly at: 'mark' | 'delete' | 'remove';
    }
  | { readonly k: 'unlock'; readonly i: number }
  | { readonly k: 'reload' };

// Starts and completions weigh more: every other op needs a recording.
const opArb: fc.Arbitrary<Op> = fc.oneof(
  {
    weight: 3,
    arbitrary: fc.record({
      k: fc.constant('start' as const),
      flat: fc.boolean(),
      locked: fc.boolean(),
    }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      k: fc.constant('complete' as const),
      i: fc.nat(7),
      mode: fc.constantFrom(
        'ok' as const,
        'truncated' as const,
        'garbled' as const,
        'wrong-file' as const
      ),
      rebuild: fc.boolean(),
    }),
  },
  fc.record({ k: fc.constant('loss' as const), i: fc.nat(7) }),
  fc.record({
    k: fc.constant('crash' as const),
    i: fc.nat(7),
    at: fc.constantFrom('mark' as const, 'delete' as const, 'remove' as const),
  }),
  fc.record({ k: fc.constant('unlock' as const), i: fc.nat(7) }),
  fc.constant({ k: 'reload' as const })
);

async function sub(
  parent: MockOPFSDirectoryHandle,
  name: string
): Promise<MockOPFSDirectoryHandle> {
  return (await parent.getDirectoryHandle(name, {
    create: true,
  })) as MockOPFSDirectoryHandle;
}

/** Every file under `folder`, path to text. */
async function snapshot(
  folder: FileSystemDirectoryHandle,
  prefix = ''
): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for await (const [name, handle] of folder.entries()) {
    if (handle.kind === 'file') {
      out[prefix + name] = await (
        await (handle as FileSystemFileHandle).getFile()
      ).text();
    } else {
      Object.assign(
        out,
        await snapshot(handle as FileSystemDirectoryHandle, `${prefix}${name}/`)
      );
    }
  }
  return out;
}

interface Recording {
  readonly ref: { readonly scenarioName: string; readonly sessionName: string };
  readonly parent: MockOPFSDirectoryHandle;
}

async function folderOf(
  rec: Recording
): Promise<FileSystemDirectoryHandle | null> {
  try {
    return await rec.parent.getDirectoryHandle(rec.ref.sessionName);
  } catch {
    return null;
  }
}

/** Runs one sequence; resolves when every invariant held after every op. */
async function runSequence(ops: readonly Op[]): Promise<void> {
  const appDir = new MockOPFSDirectoryHandle('gps-plus-slam');
  const scenario = await sub(await sub(appDir, 'scenarios'), 'park');
  (await sub(scenario, 'refPoints')).setStoredContent('p.json', '{"ref":1}');
  (await sub(appDir, 'tour-viewer')).setStoredContent('t.json', '{"tour":1}');
  appDir.setStoredContent('pending-exports.corrupt-1.json', 'old');
  const flat = await sub(appDir, 'sessions');
  const downloads = new MockOPFSDirectoryHandle('downloads');
  const untouched = async () => ({
    ref: await snapshot(await scenario.getDirectoryHandle('refPoints')),
    tour: await snapshot(await appDir.getDirectoryHandle('tour-viewer')),
    corrupt: appDir.getStoredContentAsString('pending-exports.corrupt-1.json'),
  });
  const before = await untouched();

  const held = new Set<string>();
  const list = createPendingExportStore(() => Promise.resolve(appDir));
  const deps: UnfinishedDeps = {
    appDir: () => Promise.resolve(appDir),
    list,
    locks: {
      query: () =>
        Promise.resolve({
          held: [...held].map((key) => ({ name: SESSION_LOCK_PREFIX + key })),
          pending: [],
        }),
      request: vi.fn(),
    },
    ownLockKeys: () => new Set(),
    handles: {
      remember: () => Promise.resolve(),
      recall: () => Promise.resolve(null),
      forget: () => Promise.resolve(),
    },
    isCurrentSession: () => false,
    resetSessionHandles: () => {},
    isRecordingActive: () => false,
  };

  const recordings: Recording[] = [];
  /** Recordings whose folder may be gone: a verified zip, or a loss. */
  const mayGo = new Set<string>();
  const keyOf = (rec: Recording) =>
    rec.ref.scenarioName === ''
      ? `sessions/${rec.ref.sessionName}`
      : `scenarios/park/${rec.ref.sessionName}`;
  const pick = (i: number) => recordings[i % Math.max(recordings.length, 1)];

  /** A prepare that rebuilds session.json, as for an interrupted recording. */
  function rebuildSessionJson(folder: FileSystemDirectoryHandle) {
    (folder as MockOPFSDirectoryHandle).setStoredContent(
      'session.json',
      '{"rebuilt":true}'
    );
    return Promise.resolve();
  }

  /** A completion aimed at another recording's zip is refused. */
  async function completeIntoOtherFile(
    rec: Recording,
    folder: FileSystemDirectoryHandle,
    fileName: string
  ): Promise<void> {
    const other = recordings.find(
      (r) => r !== rec && downloads.getStoredContent(`${r.ref.sessionName}.zip`)
    );
    if (other === undefined) return;
    const otherName = `${other.ref.sessionName}.zip`;
    const handle = Object.assign(
      new MockOPFSFileHandle(otherName, downloads, otherName),
      {
        requestPermission: () => Promise.resolve('granted' as const),
      }
    );
    const outcome = await completeZip('same-file', {
      sessionHandle: folder,
      storedHandle: handle,
      suggestedName: fileName,
      contributors: [],
      win: {},
    });
    expect(outcome.kind).toBe('wrong-file');
  }

  /** The picked file, as a provider that keeps it whole (`ok`), keeps less
   *  than it was given (`truncated`), or keeps the right number of bytes
   *  but not the zip (`garbled`). */
  function providerFile(
    fileName: string,
    mode: 'ok' | 'truncated' | 'garbled'
  ) {
    const handle = Object.assign(
      new MockOPFSFileHandle(fileName, downloads, fileName),
      {
        requestPermission: () => Promise.resolve('granted' as const),
      }
    );
    if (mode === 'ok') return handle;
    const real = handle.getFile.bind(handle);
    let calls = 0;
    vi.spyOn(handle, 'getFile').mockImplementation(async () => {
      calls += 1;
      const file = await real();
      if (calls === 1) return file;
      return mode === 'truncated'
        ? new File([await file.slice(1).arrayBuffer()], fileName)
        : new File([new Uint8Array(file.size)], fileName);
    });
    return handle;
  }

  async function completeAndRelease(
    rec: Recording,
    mode: 'ok' | 'truncated' | 'garbled' | 'wrong-file',
    crashDeps: UnfinishedDeps = deps,
    rebuild = false
  ): Promise<void> {
    const folder = await folderOf(rec);
    if (folder === null) return;
    const fileName = `${rec.ref.sessionName}.zip`;
    if (mode === 'wrong-file') {
      await completeIntoOtherFile(rec, folder, fileName);
      return;
    }
    const handle = providerFile(fileName, mode);
    const outcome = await completeZip('same-file', {
      sessionHandle: folder,
      storedHandle: handle,
      suggestedName: fileName,
      contributors: [],
      prepare: rebuild ? () => rebuildSessionJson(folder) : undefined,
      win: {},
    });
    if (outcome.kind !== 'written') return;
    if (mode === 'ok') {
      // The proof a completion gives must be enough for its release.
      expect(outcome.verified).toBe(true);
      mayGo.add(keyOf(rec));
    }
    // The release must check the size on its own, so a short read-back is
    // offered to it whatever completeZip said. A same-size file that is not
    // the zip only completeZip's entry read-back can tell: the size proof
    // cannot, so that one is not offered unverified.
    if (!outcome.verified && mode !== 'truncated') return;
    await releaseWith(rec, outcome, crashDeps);
  }

  /** Offer `outcome`'s proof to the release; only a verified one holds. */
  async function releaseWith(
    rec: Recording,
    outcome: Extract<CompleteOutcome, { kind: 'written' }>,
    crashDeps: UnfinishedDeps
  ): Promise<void> {
    // A folder neither its page nor `prepare` gave a session.json must
    // stay: its zip would be refused when read.
    const folder = await folderOf(rec);
    const hasMetadata =
      folder !== null &&
      (await folder.getFileHandle('session.json').then(
        () => true,
        () => false
      ));
    const released = await releaseUnfinished(
      rec.ref,
      {
        kind: 'verified-write',
        bytes: outcome.bytes,
        sizeReadBack: outcome.sizeReadBack,
        filesInZip: outcome.filesInZip,
      },
      crashDeps
    );
    if (!outcome.verified) {
      expect(released).toEqual({ kind: 'refused', reason: 'unproven' });
    } else if (!hasMetadata) {
      if (crashDeps === deps && !held.has(keyOf(rec))) {
        expect(released).toEqual({ kind: 'refused', reason: 'no-metadata' });
      }
    } else if (crashDeps === deps && !held.has(keyOf(rec))) {
      expect(released).toEqual({ kind: 'released' });
    }
  }

  type Handlers = {
    [K in Op['k']]: (op: Extract<Op, { k: K }>) => Promise<void>;
  };
  const handlers: Handlers = {
    start: async (op) => {
      const sessionName = `recording-2026-01-02_10-00-${String(recordings.length).padStart(2, '0')}utc`;
      const parent = op.flat ? flat : scenario;
      const ref = { scenarioName: op.flat ? '' : 'park', sessionName };
      const rec = { ref, parent };
      if (op.locked) held.add(keyOf(rec));
      const session = await sub(parent, sessionName);
      (await sub(session, 'actions')).setStoredContent(
        '000001.json',
        `{"n":"${sessionName}"}`
      );
      recordings.push(rec);
      // A legacy flat recording predates the list: it has no entry.
      if (!op.flat) await list.add({ ...ref, recordedAt: recordings.length });
    },
    complete: async (op) => {
      const rec = pick(op.i);
      if (rec) await completeAndRelease(rec, op.mode, deps, op.rebuild);
    },
    loss: async (op) => {
      const rec = pick(op.i);
      if (rec === undefined) return;
      const outcome = await releaseUnfinished(
        rec.ref,
        { kind: 'accepted-loss', confirmed: true },
        deps
      );
      if (outcome.kind === 'released') mayGo.add(keyOf(rec));
    },
    crash: async (op) => {
      const rec = pick(op.i);
      if (rec === undefined) return;
      const crash = () => Promise.reject(new Error('crash'));
      const crashing: UnfinishedDeps =
        op.at === 'mark'
          ? { ...deps, list: { ...list, markReleased: crash } }
          : op.at === 'remove'
            ? { ...deps, list: { ...list, remove: crash } }
            : { ...deps };
      const spy =
        op.at === 'delete'
          ? vi.spyOn(rec.parent, 'removeEntry').mockImplementationOnce(crash)
          : null;
      await completeAndRelease(rec, 'ok', crashing);
      spy?.mockRestore();
      // The page is gone: the next one loads and repairs; no card is left
      // for a folder that is gone.
      const found = await loadUnfinished(deps);
      for (const entry of found.entries) {
        const r = recordings.find(
          (x) => x.ref.sessionName === entry.sessionName
        );
        expect(r && (await folderOf(r))).not.toBeNull();
      }
    },
    unlock: (op) => {
      const rec = pick(op.i);
      if (rec) held.delete(keyOf(rec));
      return Promise.resolve();
    },
    reload: async () => {
      const found = await loadUnfinished(deps);
      const shown = [
        ...found.entries.map((e) => e.sessionName),
        ...found.unlisted.map((u) => u.sessionName),
      ];
      for (const rec of recordings) {
        const exists = (await folderOf(rec)) !== null;
        const locked = held.has(keyOf(rec));
        // A live recording elsewhere is never shown; every other folder
        // is shown once; a gone one is never shown.
        expect(shown.filter((n) => n === rec.ref.sessionName).length).toBe(
          exists && !locked ? 1 : 0
        );
      }
    },
  };

  async function checkAfterStep(): Promise<void> {
    for (const rec of recordings) {
      const gone = (await folderOf(rec)) === null;
      if (gone) expect(mayGo.has(keyOf(rec))).toBe(true);
      if (held.has(keyOf(rec))) expect(gone).toBe(false);
    }
    expect(await untouched()).toEqual(before);
  }

  for (const op of ops) {
    await (handlers[op.k] as (o: Op) => Promise<void>)(op);
    await checkAfterStep();
  }
}

const START: Op = { k: 'start', flat: false, locked: false };

describe('unfinished recordings over random sequences', () => {
  // Why this test matters: the delete is the one step that can lose a
  // user's recording for good; this drives it through every order of
  // completions, failed and foreign writes, losses, crashes at each step of
  // a release, locks and reloads, and checks after every step that a
  // folder went only with its proof and that nothing else was touched.
  it('removes a folder only after a verified write or a confirmed loss', async () => {
    await expect(
      fc.assert(
        fc.asyncProperty(
          fc.array(opArb, { minLength: 1, maxLength: 14 }),
          runSequence
        ),
        {
          numRuns: 150,
          // Each guard's own counterexample, run first on every run.
          examples: [
            [
              [
                START,
                { k: 'complete', i: 0, mode: 'truncated', rebuild: false },
              ],
            ],
            [[START, { k: 'complete', i: 0, mode: 'garbled', rebuild: false }]],
            [[START, { k: 'complete', i: 0, mode: 'ok', rebuild: true }]],
            [
              [
                START,
                START,
                { k: 'complete', i: 0, mode: 'ok', rebuild: false },
                { k: 'complete', i: 1, mode: 'wrong-file', rebuild: false },
              ],
            ],
            [
              [
                { ...START, locked: true },
                { k: 'loss', i: 0 },
                { k: 'reload' },
              ],
            ],
            [[START, { k: 'crash', i: 0, at: 'remove' }, { k: 'reload' }]],
          ],
        }
      )
    ).resolves.toBeUndefined();
  }, 120_000);
});
