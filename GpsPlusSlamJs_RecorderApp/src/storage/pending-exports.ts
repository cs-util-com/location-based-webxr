/**
 * The durable list of recordings whose zip was never finished.
 *
 * Stop notes the recording here before the summary appears, and a finished
 * packaging removes it. Whatever stops the packaging in between (the tab
 * closed, the app killed, a failure the user left) leaves the recording on
 * this list, so the setup screen can offer to package it on the next start:
 * a recording is never silently lost. The loose files themselves are already
 * in OPFS; this list only makes them reachable.
 *
 * Stored as one small JSON file in the app's OPFS folder. Every read is
 * defensive (a missing or corrupt file is an empty list) and every write is
 * a serialised read-modify-write, so a note and a removal racing each other
 * never lose one another. See pending-exports.ts.md.
 */

import { writeFileOrAbort } from 'gps-plus-slam-app-framework/storage/write-file-or-abort';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';

const log = createLogger('PendingExports');

/** One recording that has no finished zip yet. */
export interface PendingExport {
  /** The session folder name (`recording-<timestamp>`). */
  readonly sessionName: string;
  /** The scenario folder it lives in. */
  readonly scenarioName: string;
  /** When the recording stopped (ms since the epoch). */
  readonly recordedAt: number;
}

export const PENDING_EXPORTS_FILE = 'pending-exports.json';
const FILE_VERSION = 1;
/** A bound on the file, far above any real backlog. */
const MAX_ENTRIES = 200;
const MAX_NAME_LENGTH = 200;

/** A name that is safe as one OPFS path part. */
function isPathPart(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= MAX_NAME_LENGTH &&
    !/[/\\]/.test(value) &&
    value !== '.' &&
    value !== '..' &&
    !value.startsWith('..')
  );
}

export function isPendingExport(value: unknown): value is PendingExport {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    isPathPart(v.sessionName) &&
    isPathPart(v.scenarioName) &&
    typeof v.recordedAt === 'number' &&
    Number.isFinite(v.recordedAt) &&
    v.recordedAt >= 0
  );
}

/** Copy only the three known fields, so nothing else reaches the file. */
function clean(e: PendingExport): PendingExport {
  return {
    sessionName: e.sessionName,
    scenarioName: e.scenarioName,
    recordedAt: e.recordedAt,
  };
}

/**
 * Parse the file's text. Never throws: a missing, corrupt or foreign file is
 * an empty list, and malformed entries are dropped.
 */
export function parsePendingExports(text: string | null): PendingExport[] {
  if (!text) return [];
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    log.warn('pending-exports.json is not valid JSON; treating it as empty');
    return [];
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return [];
  }
  const entries = (data as { entries?: unknown }).entries;
  if (!Array.isArray(entries)) return [];
  let list: PendingExport[] = [];
  for (const e of entries) {
    if (isPendingExport(e)) list = withPendingExport(list, e);
  }
  return list;
}

/** The list with `entry` noted (once per session; the newest note last). */
export function withPendingExport(
  list: readonly PendingExport[],
  entry: PendingExport
): PendingExport[] {
  const next = withoutPendingExport(list, entry.sessionName);
  next.push(clean(entry));
  return next.slice(-MAX_ENTRIES);
}

/** The list without `sessionName`. */
export function withoutPendingExport(
  list: readonly PendingExport[],
  sessionName: string
): PendingExport[] {
  return list.filter((e) => e.sessionName !== sessionName);
}

export interface PendingExportStore {
  /** The current list (empty when the file is missing or unreadable). */
  list(): Promise<PendingExport[]>;
  /** Note a recording; resolves with the new list. Rejects when not saved. */
  add(entry: PendingExport): Promise<PendingExport[]>;
  /** Remove a recording; resolves with the new list. Rejects when not saved. */
  remove(sessionName: string): Promise<PendingExport[]>;
}

/**
 * A store over the given app directory. All operations run one at a time,
 * in call order; a failed one does not block the next.
 */
export function createPendingExportStore(
  getAppDir: () => Promise<FileSystemDirectoryHandle>
): PendingExportStore {
  let chain: Promise<unknown> = Promise.resolve();

  function serial<T>(op: () => Promise<T>): Promise<T> {
    const run = chain.then(op, op);
    chain = run.catch(() => undefined);
    return run;
  }

  async function read(): Promise<PendingExport[]> {
    const dir = await getAppDir();
    let text: string;
    try {
      const handle = await dir.getFileHandle(PENDING_EXPORTS_FILE);
      text = await (await handle.getFile()).text();
    } catch (err) {
      if (err instanceof DOMException && err.name === 'NotFoundError') {
        return [];
      }
      throw err;
    }
    return parsePendingExports(text);
  }

  async function write(list: PendingExport[]): Promise<void> {
    const dir = await getAppDir();
    const handle = await dir.getFileHandle(PENDING_EXPORTS_FILE, {
      create: true,
    });
    await writeFileOrAbort(
      handle,
      JSON.stringify({ version: FILE_VERSION, entries: list })
    );
  }

  function update(
    change: (list: PendingExport[]) => PendingExport[]
  ): Promise<PendingExport[]> {
    return serial(async () => {
      const next = change(await read());
      await write(next);
      return next;
    });
  }

  return {
    list: () => serial(read),
    add: (entry) => {
      if (!isPendingExport(entry)) {
        return Promise.reject(new Error('Invalid pending-export entry'));
      }
      return update((list) => withPendingExport(list, entry));
    },
    remove: (sessionName) =>
      update((list) => withoutPendingExport(list, sessionName)),
  };
}

/** The app's list, in `gps-plus-slam/` of this origin's OPFS. */
export const pendingExportStore: PendingExportStore = createPendingExportStore(
  async () => {
    const root = await navigator.storage.getDirectory();
    return root.getDirectoryHandle('gps-plus-slam', { create: true });
  }
);
