/**
 * The durable list of recordings whose zip has not left the device.
 *
 * Start notes the recording here once its folder exists, Stop refreshes it,
 * and it is removed only when its zip is safe (`recording/pending-export-marks.ts`).
 * Whatever happens in between (the tab closed, the app killed, a failure
 * the user left, a zip never shared) leaves the recording on this list, so
 * the setup screen can offer it on the next start: a recording is never
 * silently lost. The loose files themselves are already in OPFS; this list
 * only makes them reachable. The list is capped at MAX_ENTRIES, far above
 * any real backlog; an entry dropped at the cap is named in a warning.
 *
 * Stored as one small JSON file in the app's OPFS folder. Every read is
 * defensive (a missing or corrupt file is an empty list), a corrupt file is
 * copied aside before it is replaced, and every write is a serialised
 * read-modify-write, so a note and a removal racing each other never lose
 * one another. See pending-exports.ts.md.
 */

import { writeFileOrAbort } from 'gps-plus-slam-app-framework/storage/write-file-or-abort';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';

const log = createLogger('PendingExports');

/** One recording that has no finished zip yet. */
export interface PendingExport {
  /** The session folder name (`recording-<timestamp>`). */
  readonly sessionName: string;
  /** The scenario folder it lives in; '' for the legacy flat `sessions/`
   *  layout (only an entry marked `released` on its way out names one). */
  readonly scenarioName: string;
  /**
   * When the recording started (ms since the epoch), replaced by its end
   * time at Stop. An entry from a recording interrupted before Stop keeps
   * the start time.
   */
  readonly recordedAt: number;
  /**
   * The name of the zip file the user picked for this recording at Start
   * (the browser's own name for it, which may carry a "(1)"). Absent when
   * no file was picked. Its handle is kept apart (`picked-zip-handles.ts`):
   * a handle is no JSON.
   */
  readonly fileName?: string;
  /**
   * Set as the first step of a release (a size-verified zip write, or an
   * accepted loss): the folder is being deleted. A load finds such an
   * entry after a crash and finishes the release; it is never shown.
   */
  readonly released?: true;
}

export const PENDING_EXPORTS_FILE = 'pending-exports.json';
const FILE_VERSION = 1;
/** A bound on the file, far above any real backlog (see {@link capped}). */
const MAX_ENTRIES = 200;
const MAX_NAME_LENGTH = 200;
/** A file name as Android or a desktop gives it is far shorter. */
const MAX_FILE_NAME_LENGTH = 255;
/** How many dropped sessions the cap warning names before it only counts. */
const MAX_NAMED_IN_WARNING = 10;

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
    (isPathPart(v.scenarioName) || v.scenarioName === '') &&
    typeof v.recordedAt === 'number' &&
    Number.isFinite(v.recordedAt) &&
    v.recordedAt >= 0
  );
}

function isFileName(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= MAX_FILE_NAME_LENGTH
  );
}

/** Copy only the known fields, so nothing else reaches the file. An
 *  unusable file name is dropped alone; `released` is kept only as true. */
function clean(e: PendingExport): PendingExport {
  return {
    sessionName: e.sessionName,
    scenarioName: e.scenarioName,
    recordedAt: e.recordedAt,
    ...(isFileName(e.fileName) ? { fileName: e.fileName } : {}),
    ...(e.released === true ? { released: true as const } : {}),
  };
}

/**
 * Read the file's text. Never throws. `intact` is false when the text is
 * there but is not a list file (not JSON, or not `{ entries: [...] }`): its
 * entries cannot be read, so the file must not simply be overwritten.
 * Malformed entries inside an intact file are dropped.
 */
export function readPendingExportsFile(text: string | null): {
  entries: PendingExport[];
  intact: boolean;
} {
  if (!text) return { entries: [], intact: true };
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    log.warn('pending-exports.json is not valid JSON; treating it as empty');
    return { entries: [], intact: false };
  }
  const entries =
    typeof data === 'object' && data !== null && !Array.isArray(data)
      ? (data as { entries?: unknown }).entries
      : undefined;
  if (!Array.isArray(entries)) return { entries: [], intact: false };
  // Last note wins and moves to the end (delete, then set), in one pass:
  // a file of any size reads in linear time.
  const bySession = new Map<string, PendingExport>();
  for (const e of entries) {
    if (!isPendingExport(e)) continue;
    bySession.delete(e.sessionName);
    bySession.set(e.sessionName, clean(e));
  }
  return { entries: capped([...bySession.values()]), intact: true };
}

/** The entries of a file's text (see {@link readPendingExportsFile}). */
export function parsePendingExports(text: string | null): PendingExport[] {
  return readPendingExportsFile(text).entries;
}

/** Where a corrupt list is copied before a write replaces it. */
export function corruptCopyName(at: number): string {
  return `pending-exports.corrupt-${at}.json`;
}

/**
 * The newest MAX_ENTRIES of `list`. Dropping the oldest is never silent: one
 * warning names the newest dropped sessions (just below the cut, the likeliest
 * still wanted) and counts the older ones (their files stay in OPFS), so its
 * length stays bounded however large the file was. The count comes before
 * the names, oldest first, so it cannot be read as "older than the last name".
 */
function capped(list: PendingExport[]): PendingExport[] {
  if (list.length <= MAX_ENTRIES) return list;
  const dropped = list.slice(0, list.length - MAX_ENTRIES);
  const named = dropped
    .slice(-MAX_NAMED_IN_WARNING)
    .map((e) => e.sessionName)
    .join(', ');
  const older = dropped.length - MAX_NAMED_IN_WARNING;
  log.warn(
    `The recovery list is over ${MAX_ENTRIES} entries; no longer listing the oldest ${dropped.length} (their files stay on this device): ${older > 0 ? `${older} older not named, then ` : ''}${named}`
  );
  return list.slice(-MAX_ENTRIES);
}

/**
 * The list with `entry` noted (once per session; the newest note last). A
 * note without a file name keeps the one an earlier note carried (Stop
 * notes the recording again without it). A note never carries `released`
 * over: a recording noted again is live, and a live recording is never
 * deleted.
 */
export function withPendingExport(
  list: readonly PendingExport[],
  entry: PendingExport
): PendingExport[] {
  const earlier = list.find((e) => e.sessionName === entry.sessionName);
  const next = withoutPendingExport(list, entry.sessionName);
  const { released: _released, ...noted } = clean(entry);
  next.push(
    noted.fileName === undefined && earlier?.fileName !== undefined
      ? { ...noted, fileName: earlier.fileName }
      : noted
  );
  return capped(next);
}

/**
 * The list with `entry`'s session marked `released`: the entry is kept
 * with its fields (or added, for a recording that had none) and the flag
 * set, as the first step of a release.
 */
export function withReleasedExport(
  list: readonly PendingExport[],
  entry: PendingExport
): PendingExport[] {
  const earlier = list.find((e) => e.sessionName === entry.sessionName);
  const next = withoutPendingExport(list, entry.sessionName);
  next.push({ ...clean(earlier ?? entry), released: true });
  return capped(next);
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
  /** Mark a recording released (the first step of a release), adding it
   *  when it is not listed; resolves with the new list. Rejects when not
   *  saved, and then nothing may be deleted. */
  markReleased(entry: PendingExport): Promise<PendingExport[]>;
}

/**
 * A store over the given app directory. All operations run one at a time,
 * in call order; a failed one does not block the next.
 */
export function createPendingExportStore(
  getAppDir: () => Promise<FileSystemDirectoryHandle>,
  now: () => number = Date.now
): PendingExportStore {
  let chain: Promise<unknown> = Promise.resolve();

  function serial<T>(op: () => Promise<T>): Promise<T> {
    const run = chain.then(op, op);
    chain = run.catch(() => undefined);
    return run;
  }

  async function readFile(): Promise<{ text: string | null }> {
    const dir = await getAppDir();
    try {
      const handle = await dir.getFileHandle(PENDING_EXPORTS_FILE);
      return { text: await (await handle.getFile()).text() };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'NotFoundError') {
        return { text: null };
      }
      throw err;
    }
  }

  async function read(): Promise<PendingExport[]> {
    return parsePendingExports((await readFile()).text);
  }

  /**
   * Copy an unreadable list aside before it is replaced, so its entries can
   * still be found by hand. A failed copy is logged and does not block the
   * write: the recording being noted matters more than the old file.
   */
  async function keepCorruptCopy(text: string): Promise<void> {
    const name = corruptCopyName(now());
    try {
      const dir = await getAppDir();
      const handle = await dir.getFileHandle(name, { create: true });
      await writeFileOrAbort(handle, text);
      log.warn(`pending-exports.json was unreadable; kept a copy as ${name}`);
    } catch (err) {
      log.error(`Could not keep a copy of the unreadable list (${name}):`, err);
    }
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
      const { text } = await readFile();
      const file = readPendingExportsFile(text);
      if (!file.intact && text !== null) await keepCorruptCopy(text);
      const next = change(file.entries);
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
    markReleased: (entry) => {
      if (!isPendingExport(entry)) {
        return Promise.reject(new Error('Invalid pending-export entry'));
      }
      return update((list) => withReleasedExport(list, entry));
    },
  };
}

/** The app's list, in `gps-plus-slam/` of this origin's OPFS. */
export const pendingExportStore: PendingExportStore = createPendingExportStore(
  async () => {
    const root = await navigator.storage.getDirectory();
    return root.getDirectoryHandle('gps-plus-slam', { create: true });
  }
);
