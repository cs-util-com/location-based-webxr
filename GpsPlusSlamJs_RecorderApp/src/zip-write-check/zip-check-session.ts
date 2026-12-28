/**
 * The three actions of the zip write check: make the file, add to it, check
 * it. Every step of a write is noted in the page's store BEFORE it happens,
 * so a page that dies leaves the truth behind.
 *
 * @see zip-check-session.ts.md
 */

import type { KeyValueStore } from 'gps-plus-slam-app-framework/storage/key-value-db';
import type {
  SaveFilePick,
  WritableFileHandle,
} from 'gps-plus-slam-app-framework/storage/save-target';
import {
  appendEntriesToZipFile,
  inspectZipDirectory,
  type AppendEntriesOptions,
  type ZipAppendEntry,
} from 'gps-plus-slam-app-framework/storage/zip-append';
import {
  blockBytes,
  blockEntry,
  blockPath,
  emptyZip,
  MB,
  type ExpectedEntry,
} from './zip-check-blocks';
import { crc32 } from 'gps-plus-slam-app-framework/utils/crc32';
import {
  checkZipFile,
  messageOf,
  type ExpectedFile,
  type Verdict,
} from './zip-check-verdict';
import {
  initialZipCheckState,
  zipCheckActions as actions,
  type WritePart,
  type ZipCheckState,
  type ZipCheckStore,
} from './zip-check-slice';

const STATE_KEY = 'state';
const HANDLE_KEY = 'handle';
const NOTE_EVERY_MS = 500;
/** A copy that still runs writes far more often than this. */
const SETTLE_MS = 5000;
/** Added entries take their bytes from numbers no old block has. */
const ADDED_FROM = 1_000_000;

export interface ZipCheckDeps {
  readonly store: ZipCheckStore;
  /** Kept across page loads (IndexedDB). */
  readonly kept: KeyValueStore;
  /** Opens the save dialog; called inside the click, before any await. */
  readonly pickFile: () => Promise<SaveFilePick>;
  readonly now: () => number;
  readonly wait: (ms: number) => Promise<void>;
}

export interface ZipCheckSession {
  restore(): Promise<void>;
  /** Make a file of `mb` MB: in a file the person picks, or again in the
   *  one that is kept. */
  make(mb: number, where: 'pick' | 'same'): Promise<void>;
  add(): Promise<void>;
  check(): Promise<void>;
  nextRound(): Promise<void>;
  startAgain(): Promise<void>;
}

export function createZipCheckSession(deps: ZipCheckDeps): ZipCheckSession {
  const { store, kept, now } = deps;
  let handle: WritableFileHandle | null = null;

  const save = (): Promise<void> => kept.put(STATE_KEY, store.getState());
  const say = (text: string): void => {
    store.dispatch(actions.said(text));
  };
  /** Shows what went wrong instead of leaving the page at "busy". */
  const guarded = async (run: () => Promise<void>): Promise<void> => {
    try {
      await run();
    } catch (err) {
      say(messageOf(err));
    }
  };

  /** The kept handle with write permission, or null after telling why. */
  const openHandle = async (): Promise<WritableFileHandle | null> => {
    if (handle === null) {
      say('The page no longer knows the file. Make the test file again.');
      return null;
    }
    const answer = await handle.requestPermission?.({ mode: 'readwrite' });
    if (answer === undefined || answer === 'granted') return handle;
    say(
      'Chrome did not get permission for the file. Press again and allow it.'
    );
    return null;
  };

  /** The real append, with the start of each part reported first. */
  const append = async (
    target: FileSystemFileHandle,
    entries: readonly ZipAppendEntry[],
    onPart: (part: WritePart) => Promise<void>,
    options?: AppendEntriesOptions
  ): Promise<{ bytes: number; swapMs: number }> => {
    let swapFrom = 0;
    const observed = observeWrite(target, async (part) => {
      await onPart(part);
      if (part === 3) swapFrom = now();
    });
    const directory = await inspectZipDirectory(await target.getFile());
    if (directory.kind === 'fallback') throw new Error(directory.message);
    const result = await appendEntriesToZipFile(
      observed,
      directory,
      entries,
      options
    );
    if (result.kind === 'fallback') throw new Error(result.message);
    return { bytes: result.bytes, swapMs: now() - swapFrom };
  };

  /**
   * The verdict on a file nobody writes any more. The browser can begin and
   * finish its copy after the page is gone, so only the whole new file is
   * final at once: damage, and an old file that seems to have survived, count
   * once size and time of the file stand still.
   */
  const checkWhenSettled = async (
    target: FileSystemFileHandle,
    expected: ExpectedFile,
    onProgress: (done: number, total: number) => void
  ): Promise<Verdict> => {
    for (;;) {
      const before = await stampOf(target);
      const verdict = await checkZipFile(target, expected, onProgress);
      if (verdict.kind === 'new-whole') return verdict;
      await deps.wait(SETTLE_MS);
      if ((await stampOf(target)) === before) return verdict;
    }
  };

  const pick = async (): Promise<boolean> => {
    const picked = await deps.pickFile();
    if (picked.kind === 'picked') {
      handle = picked.handle;
      return true;
    }
    say(
      picked.kind === 'cancelled'
        ? 'No place was chosen. Press again to choose one.'
        : 'This browser has no save dialog for this page. Use Chrome on Android, version 132 or newer.'
    );
    return false;
  };

  return {
    restore: () =>
      guarded(async () => {
        const state = await kept.get(STATE_KEY);
        const keptHandle = await kept.get(HANDLE_KEY);
        if (!isState(state)) return;
        handle = (keptHandle as WritableFileHandle | undefined) ?? null;
        store.dispatch(actions.restored(state));
      }),

    make: (mb, where) =>
      guarded(async () => {
        if (where === 'pick' && !(await pick())) return;
        const target = await openHandle();
        if (target === null) return;
        store.dispatch(actions.makeStarted(mb));
        await kept.put(HANDLE_KEY, target);
        await save();
        const writable = await target.createWritable();
        await writable.write(emptyZip());
        await writable.close();
        const made: ExpectedEntry[] = [];
        const blocks = Array.from({ length: mb }, (_, i) =>
          blockEntry(blockPath(i + 1), i + 1, (entry) => made.push(entry))
        );
        const { bytes, swapMs } = await append(
          target,
          blocks,
          () => Promise.resolve(),
          {
            onProgress: ({ filesDone, filesTotal }) => {
              store.dispatch(
                actions.progressed({ done: filesDone, total: filesTotal })
              );
            },
          }
        );
        store.dispatch(
          actions.makeFinished({ mb, bytes, entries: made, swapMs })
        );
        await save();
      }),

    add: () =>
      guarded(async () => {
        const target = await openHandle();
        if (target === null) return;
        const number = store.getState().writes + 1;
        const path = `added/${String(number).padStart(6, '0')}.bin`;
        const bytes = blockBytes(ADDED_FROM + number);
        store.dispatch(
          actions.writeStarted({ path, size: MB, crc: crc32(bytes) })
        );
        const from = now();
        let part: WritePart = 1;
        const note = (): Promise<void> => {
          store.dispatch(actions.writeSeen({ part, seenMs: now() - from }));
          return save();
        };
        // A missed note only makes the shown time older.
        const timer = setInterval(
          () => void note().catch(() => {}),
          NOTE_EVERY_MS
        );
        try {
          // Without this note a cut write could not be told from none.
          await save();
          const done = await append(
            target,
            [
              {
                path,
                size: MB,
                read: () => Promise.resolve(new Blob([bytes])),
              },
            ],
            (next) => {
              part = next;
              return note();
            }
          );
          store.dispatch(
            actions.writeFinished({ ...done, writeMs: now() - from })
          );
        } catch (err) {
          store.dispatch(actions.writeFailed(messageOf(err)));
        } finally {
          clearInterval(timer);
        }
        await save();
      }),

    check: () =>
      guarded(async () => {
        const target = await openHandle();
        const { file, write } = store.getState();
        if (target === null || file === null || write === null) return;
        store.dispatch(actions.checkStarted());
        const verdict = await checkWhenSettled(
          target,
          { old: file.entries, oldBytes: file.bytes, added: write.entry },
          (done, total) => {
            store.dispatch(actions.progressed({ done, total }));
          }
        );
        store.dispatch(actions.checked(verdict));
        await save();
      }),

    nextRound: () =>
      guarded(() => {
        store.dispatch(actions.nextRound());
        return save();
      }),

    startAgain: () =>
      guarded(() => {
        store.dispatch(actions.startedAgain());
        return save();
      }),
  };
}

/** Changes with every write to the file; the same while it cannot be opened. */
async function stampOf(handle: FileSystemFileHandle): Promise<string> {
  try {
    const { size, lastModified } = await handle.getFile();
    return `${size} ${lastModified}`;
  } catch {
    return 'none';
  }
}

/** `handle` with the start of parts 2 and 3 reported, and awaited, first. */
function observeWrite(
  handle: FileSystemFileHandle,
  onPart: (part: WritePart) => Promise<void>
): FileSystemFileHandle {
  return {
    kind: handle.kind,
    name: handle.name,
    getFile: () => handle.getFile(),
    createWritable: async (options?: FileSystemCreateWritableOptions) => {
      const writable = await handle.createWritable(options);
      await onPart(2);
      return {
        write: (data: FileSystemWriteChunkType) => writable.write(data),
        seek: (position: number) => writable.seek(position),
        truncate: (size: number) => writable.truncate(size),
        abort: () => writable.abort(),
        close: async () => {
          await onPart(3);
          await writable.close();
        },
      };
    },
  } as unknown as FileSystemFileHandle;
}

/** Whether a kept value has the shape this version of the page writes. */
function isState(value: unknown): value is ZipCheckState {
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.keys(initialZipCheckState).every((key) => key in value) &&
    Array.isArray((value as ZipCheckState).rounds)
  );
}
