/**
 * Read-only matching of picked zips on the phone against the recording
 * folders in browser storage (OPFS).
 *
 * - MATCH BY CONTENT, NOT BY NAME. Reuses `complete-zip.ts`'s first-action
 *   rule (`actions/000001.json` byte-equal); a zip without that entry or a
 *   session without a readable first action never matches.
 * - COMPARE CENTRAL DIRECTORY ONLY. Opens each zip once under
 *   `PICKED_ZIP_LIMITS`, inflates only `actions/000001.json`, and compares
 *   every session file's path and byte size against the central directory's
 *   `uncompressedSize` without inflating the images or loading whole zips.
 * - READ-ONLY. Never modifies any zip or deletes any OPFS folder. Zips from
 *   a picked directory never carry a writable handle; zips from a multi-file
 *   pick keep their file handle so "Complete" can ask write permission on it.
 *
 * @see match-picked-zips.ts.md
 */

import type { FileEntry } from '@zip.js/zip.js';
import { endSession } from 'gps-plus-slam-app-framework/state';
import { DecompressionBudget } from 'gps-plus-slam-app-framework/storage';
import type { WritableFileHandle } from 'gps-plus-slam-app-framework/storage/save-target';
import { withCappedZipEntries } from 'gps-plus-slam-app-framework/storage/zip-reader';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import {
  listSessionFiles,
  type SessionFileEntry,
} from '../storage/session-folders';
import {
  isFileEntry,
  matchFirstAction,
  PICKED_ZIP_LIMITS,
  readSessionFirstAction,
  readZipFirstAction,
  zipEntrySizes,
  type ZipIdentity,
} from './complete-zip';

const log = createLogger('MatchPickedZips');

const ZIP_FILE = /\.zip$/i;
/** Maximum directory nesting walked when collecting zips from a picked folder. */
const MAX_DIR_DEPTH = 3;
/** Yield periodically so Cancel clicks and scrolling stay responsive on large lists. */
const YIELD_EVERY_ZIPS = 10;
/** Emit progress every N OPFS files read while walking a matched session folder. */
const SESSION_FILE_PROGRESS_STEP = 25;

/** One picked zip source to inspect (read-only). */
export interface PickedZipSource {
  readonly name: string;
  getFile(): Promise<File>;
  /** Present only for handles from `showOpenFilePicker({ multiple: true })`;
   *  null for files found inside a picked directory. */
  readonly writableHandle: WritableFileHandle | null;
}

/** One open recording folder to match against picked zips. */
export interface MatchCandidateSession {
  readonly key: string;
  readonly openSession: () => Promise<FileSystemDirectoryHandle | null>;
}

/** Result of matching a session folder against its best matching picked zip. */
export type ZipMatchOutcome =
  | {
      readonly status: 'complete';
      readonly identity: ZipIdentity;
      readonly fileName: string;
      readonly zipBytes: number;
      readonly filesChecked: number;
      readonly filesFound: number;
      /** True when the zip holds every file except the bare final endSession marker. */
      readonly endMarkerOnly?: boolean;
      readonly writableHandle: WritableFileHandle | null;
      /** The zip this match was read from, so it can be read again. */
      readonly source: PickedZipSource;
    }
  | {
      readonly status: 'incomplete';
      readonly identity: ZipIdentity;
      readonly fileName: string;
      readonly zipBytes: number;
      readonly filesChecked: number;
      readonly filesFound: number;
      readonly missingImages: number;
      readonly missingOther: number;
      /** True when every session file already in the zip has the same byte size
       *  as the browser copy, so in-place append can add only the missing files. */
      readonly allExistingSizesMatch: boolean;
      readonly writableHandle: WritableFileHandle | null;
      readonly source: PickedZipSource;
    };

interface MatchProgressReport {
  readonly phase: 'indexing' | 'zips';
  readonly checked: number;
  readonly total: number;
  readonly sessionFilesRead: number;
}

interface MatchPickedZipsOptions {
  readonly signal?: AbortSignal;
  readonly onProgress?: (progress: MatchProgressReport) => void;
  readonly onMatch?: (key: string, match: ZipMatchOutcome) => void;
}

/** Why a recording could not be compared against picked zips. */
type UncomparableReason = 'folder-unreadable' | 'no-first-action' | 'ambiguous';

interface MatchRunResult {
  readonly matches: ReadonlyMap<string, ZipMatchOutcome>;
  /** Keys of sessions whose first action was read and compared against zips. */
  readonly comparedKeys: ReadonlySet<string>;
  /** Sessions skipped from comparison, with the reason each could not be compared. */
  readonly uncomparable: ReadonlyMap<string, UncomparableReason>;
  readonly checked: number;
  readonly total: number;
  readonly unreadable: number;
  readonly cancelled: boolean;
}

async function walkDirectoryEntry(
  dir: FileSystemDirectoryHandle,
  name: string,
  handle: FileSystemHandle,
  signal: AbortSignal | undefined,
  depth: number,
  out: PickedZipSource[]
): Promise<void> {
  if (handle.kind === 'file') {
    if (!ZIP_FILE.test(name)) return;
    const fileHandle = handle as FileSystemFileHandle;
    out.push({
      name,
      getFile: () => fileHandle.getFile(),
      writableHandle: null,
    });
    return;
  }
  if (depth >= MAX_DIR_DEPTH) return;
  try {
    const sub = await dir.getDirectoryHandle(name);
    await collectInto(sub, signal, depth + 1, out);
  } catch (err) {
    log.warn(`Skipping unreadable directory ${name}:`, err);
  }
}

async function collectInto(
  dir: FileSystemDirectoryHandle,
  signal: AbortSignal | undefined,
  depth: number,
  out: PickedZipSource[]
): Promise<void> {
  if (signal?.aborted || depth > MAX_DIR_DEPTH) return;
  for await (const [name, handle] of dir.entries()) {
    if (signal?.aborted) break;
    await walkDirectoryEntry(dir, name, handle, signal, depth, out);
  }
}

/**
 * Collect `.zip` files from a picked directory (read-only: `writableHandle`
 * is always null). The walk is raced against `signal`: a listing step that
 * never answers cannot hold a cancelled scan, which gets the zips found so
 * far.
 */
export async function collectZipSourcesFromDirectory(
  dir: FileSystemDirectoryHandle,
  signal?: AbortSignal
): Promise<PickedZipSource[]> {
  const out: PickedZipSource[] = [];
  const walked = await unlessAborted(collectInto(dir, signal, 0, out), signal);
  // A copy: the walk left running after an abort may still add to `out`.
  return walked === ABORTED ? [...out] : out;
}

/** Wrap handles returned by `showOpenFilePicker({ multiple: true })`. */
export function zipSourcesFromPickedFiles(
  handles: readonly WritableFileHandle[]
): PickedZipSource[] {
  return handles.map((handle) => ({
    name: handle.name,
    getFile: () => handle.getFile(),
    writableHandle: handle,
  }));
}

/** Fast lookup key for exact first-action bytes; matches are still verified byte-by-byte. */
function bytesIndexKey(bytes: Uint8Array): string {
  let key = `${bytes.byteLength}:`;
  const limit = Math.min(bytes.byteLength, 256);
  for (let i = 0; i < limit; i += 1) {
    key += String.fromCharCode(bytes[i]!);
  }
  return key;
}

const ACTION_REL_PATH = /^actions\/(\d{6,})\.json$/;
const ACTION_FILE_NAME = /^(\d{6,})\.json$/;
/** Upper bound on a bare `{"type":"recording/endSession"}` JSON file. */
const MAX_END_MARKER_BYTES = 256;

/**
 * Whether `text` parses as a plain JSON object equal to `{ type: endSession.type }`
 * with no other keys.
 */
function isBareEndSessionMarker(text: string): boolean {
  try {
    const parsed: unknown = JSON.parse(text);
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return false;
    }
    const keys = Object.keys(parsed);
    return (
      keys.length === 1 &&
      keys[0] === 'type' &&
      (parsed as { readonly type?: unknown }).type === endSession.type
    );
  } catch {
    return false;
  }
}

/** Whether `actionsDir/<name>` is a bare `{ type: endSession.type }` marker. */
async function isBareEndMarkerActionFile(
  actionsDir: FileSystemDirectoryHandle,
  fileName: string
): Promise<boolean> {
  const file = await (await actionsDir.getFileHandle(fileName)).getFile();
  if (file.size === 0 || file.size > MAX_END_MARKER_BYTES) return false;
  return isBareEndSessionMarker(await file.text());
}

/**
 * Whether `sessionHandle`'s highest-numbered `actions/NNNNNN.json` file is a
 * bare `{ type: endSession.type }` marker with no extra keys.
 */
export async function hasBareEndMarkerLastAction(
  sessionHandle: FileSystemDirectoryHandle
): Promise<boolean> {
  try {
    const actionsDir = await sessionHandle.getDirectoryHandle('actions');
    let bestNum = -1;
    let bestName: string | null = null;
    for await (const [name, handle] of actionsDir.entries()) {
      if (handle.kind !== 'file') continue;
      const m = ACTION_FILE_NAME.exec(name);
      if (m === null) continue;
      const num = Number(m[1]);
      if (num > bestNum) {
        bestNum = num;
        bestName = name;
      }
    }
    if (bestName === null) return false;
    return await isBareEndMarkerActionFile(actionsDir, bestName);
  } catch {
    return false;
  }
}

/** Highest-numbered `actions/NNNNNN.json` relative path in `sessionFiles`, or null. */
function highestActionRelPath(
  sessionFiles: readonly SessionFileEntry[]
): string | null {
  let bestNum = -1;
  let bestPath: string | null = null;
  for (const file of sessionFiles) {
    const m = ACTION_REL_PATH.exec(file.relativePath);
    if (m === null) continue;
    const num = Number(m[1]);
    if (num > bestNum) {
      bestNum = num;
      bestPath = file.relativePath;
    }
  }
  return bestPath;
}

/**
 * True when the single missing path is the session's highest-numbered
 * `actions/NNNNNN.json`, the zip has no entry under that path (a size
 * mismatch is not a missing file), and the missing path itself holds a bare
 * `{ type: endSession.type }` marker with no extra keys.
 */
async function isMissingOnlyEndMarker(
  sessionHandle: FileSystemDirectoryHandle,
  sessionFiles: readonly SessionFileEntry[],
  missingPaths: readonly string[],
  absentPaths: ReadonlySet<string>
): Promise<boolean> {
  if (missingPaths.length !== 1) return false;
  const missing = missingPaths[0]!;
  if (!absentPaths.has(missing)) return false;
  if (missing !== highestActionRelPath(sessionFiles)) return false;
  const fileName = missing.slice('actions/'.length);
  try {
    const actionsDir = await sessionHandle.getDirectoryHandle('actions');
    return await isBareEndMarkerActionFile(actionsDir, fileName);
  } catch {
    return false;
  }
}

/** Compare every session file against the zip central directory by path and uncompressed size. */
function compareSessionToZipEntries(
  sessionFiles: readonly SessionFileEntry[],
  zipFiles: readonly FileEntry[]
): {
  filesChecked: number;
  filesFound: number;
  missingImages: number;
  missingOther: number;
  missingPaths: string[];
  /** Missing paths the zip has no entry for at all. */
  absentPaths: Set<string>;
} {
  const sizes = zipEntrySizes(zipFiles);
  let filesFound = 0;
  let missingImages = 0;
  let missingOther = 0;
  const missingPaths: string[] = [];
  const absentPaths = new Set<string>();
  for (const file of sessionFiles) {
    const zipSize = sizes.get(file.relativePath);
    if (zipSize === file.size) {
      filesFound += 1;
    } else {
      missingPaths.push(file.relativePath);
      if (zipSize === undefined) absentPaths.add(file.relativePath);
      if (file.isImage) {
        missingImages += 1;
      } else {
        missingOther += 1;
      }
    }
  }
  return {
    filesChecked: sessionFiles.length,
    filesFound,
    missingImages,
    missingOther,
    missingPaths,
    absentPaths,
  };
}

/** Whether `candidate` improves on `current` for the same recording. */
function isBetterZipMatch(
  candidate: ZipMatchOutcome,
  current: ZipMatchOutcome | undefined
): boolean {
  if (current === undefined) return true;
  if (candidate.status === 'complete' && current.status !== 'complete') {
    return true;
  }
  if (current.status === 'complete' && candidate.status !== 'complete') {
    return false;
  }
  if (candidate.filesFound !== current.filesFound) {
    return candidate.filesFound > current.filesFound;
  }
  return candidate.writableHandle !== null && current.writableHandle === null;
}

interface IndexedSession {
  readonly key: string;
  readonly handle: FileSystemDirectoryHandle;
  readonly firstAction: Uint8Array;
  files: SessionFileEntry[] | null;
}

interface IndexedSessionsResult {
  readonly index: Map<string, IndexedSession[]>;
  readonly comparedKeys: Set<string>;
  readonly uncomparable: Map<string, UncomparableReason>;
}

type IndexOutcome =
  | { readonly kind: 'indexed'; readonly entry: IndexedSession }
  | { readonly kind: 'skipped'; readonly reason: UncomparableReason };

/** Open one recording and read its first action, or say why it cannot be compared. */
async function indexOne(
  candidate: MatchCandidateSession
): Promise<IndexOutcome> {
  let handle: FileSystemDirectoryHandle | null;
  try {
    handle = await candidate.openSession();
  } catch (err) {
    log.warn(`Could not open ${candidate.key} for matching:`, err);
    return { kind: 'skipped', reason: 'folder-unreadable' };
  }
  if (handle === null) return { kind: 'skipped', reason: 'folder-unreadable' };
  const firstAction = await readSessionFirstAction(handle);
  if (firstAction === null) {
    return { kind: 'skipped', reason: 'no-first-action' };
  }
  return {
    kind: 'indexed',
    entry: { key: candidate.key, handle, firstAction, files: null },
  };
}

/** Index sessions by their first action, recording why any skipped session could not be compared. */
async function indexSessions(
  sessions: readonly MatchCandidateSession[],
  signal?: AbortSignal,
  onProgress?: (progress: MatchProgressReport) => void
): Promise<IndexedSessionsResult> {
  const index = new Map<string, IndexedSession[]>();
  const comparedKeys = new Set<string>();
  const uncomparable = new Map<string, UncomparableReason>();
  let indexedCount = 0;
  for (const candidate of sessions) {
    if (signal?.aborted) break;
    const outcome = await unlessAborted(indexOne(candidate), signal);
    if (outcome === ABORTED) break;
    if (outcome.kind === 'skipped') {
      uncomparable.set(candidate.key, outcome.reason);
    } else {
      comparedKeys.add(candidate.key);
      const bucketKey = bytesIndexKey(outcome.entry.firstAction);
      const bucket = index.get(bucketKey);
      if (bucket === undefined) index.set(bucketKey, [outcome.entry]);
      else bucket.push(outcome.entry);
    }
    indexedCount += 1;
    onProgress?.({
      phase: 'indexing',
      checked: indexedCount,
      total: sessions.length,
      sessionFilesRead: 0,
    });
    await maybeYield(indexedCount, signal);
  }
  dropAmbiguousSessions(index, comparedKeys, uncomparable);
  return { index, comparedKeys, uncomparable };
}

/**
 * Remove any set of two or more sessions with byte-equal first actions from
 * comparison and mark each `'ambiguous'`, so a zip can never match or free
 * the wrong copy.
 */
function dropAmbiguousSessions(
  index: Map<string, IndexedSession[]>,
  comparedKeys: Set<string>,
  uncomparable: Map<string, UncomparableReason>
): void {
  for (const [bucketKey, bucket] of index.entries()) {
    if (bucket.length < 2) continue;
    const unique: IndexedSession[] = [];
    for (let i = 0; i < bucket.length; i += 1) {
      const a = bucket[i]!;
      const duplicate = bucket.some(
        (b, j) =>
          i !== j && matchFirstAction(a.firstAction, b.firstAction) === 'same'
      );
      if (duplicate) {
        comparedKeys.delete(a.key);
        uncomparable.set(a.key, 'ambiguous');
      } else {
        unique.push(a);
      }
    }
    if (unique.length === 0) index.delete(bucketKey);
    else index.set(bucketKey, unique);
  }
}

function buildOutcome(
  zip: PickedZipSource,
  zipBytes: number,
  identity: ZipIdentity,
  cmp: ReturnType<typeof compareSessionToZipEntries>,
  endMarkerOnly: boolean
): ZipMatchOutcome {
  if (cmp.filesFound === cmp.filesChecked) {
    return {
      status: 'complete',
      identity,
      fileName: zip.name,
      zipBytes,
      filesChecked: cmp.filesChecked,
      filesFound: cmp.filesFound,
      writableHandle: zip.writableHandle,
      source: zip,
    };
  }
  if (endMarkerOnly) {
    return {
      status: 'complete',
      identity,
      endMarkerOnly: true,
      fileName: zip.name,
      zipBytes,
      filesChecked: cmp.filesChecked,
      filesFound: cmp.filesFound,
      writableHandle: zip.writableHandle,
      source: zip,
    };
  }
  return {
    status: 'incomplete',
    identity,
    fileName: zip.name,
    zipBytes,
    filesChecked: cmp.filesChecked,
    filesFound: cmp.filesFound,
    missingImages: cmp.missingImages,
    missingOther: cmp.missingOther,
    allExistingSizesMatch: cmp.absentPaths.size === cmp.missingPaths.length,
    writableHandle: zip.writableHandle,
    source: zip,
  };
}

/** The session's files, read once and cached; null (and the session marked
 *  `folder-unreadable`) when its folder cannot be read. The next zip of the
 *  session reads again; see `restoreRetriedSessions` for when a session the
 *  retry could read counts as compared again. */
async function sessionFilesOf(
  session: IndexedSession,
  indexed: IndexedSessionsResult,
  onSessionFileRead?: () => void
): Promise<SessionFileEntry[] | null> {
  if (session.files !== null) return session.files;
  try {
    session.files = await listSessionFiles(session.handle, () =>
      onSessionFileRead?.()
    );
    return session.files;
  } catch (err) {
    log.warn(`Could not read files of ${session.key} for matching:`, err);
    indexed.comparedKeys.delete(session.key);
    indexed.uncomparable.set(session.key, 'folder-unreadable');
    return null;
  }
}

/** Whether the zip misses exactly one file and that file is the bare end marker. */
function missesOnlyEndMarker(
  sessionHandle: FileSystemDirectoryHandle,
  sessionFiles: readonly SessionFileEntry[],
  cmp: ReturnType<typeof compareSessionToZipEntries>
): Promise<boolean> {
  if (cmp.filesFound !== cmp.filesChecked - 1) return Promise.resolve(false);
  return isMissingOnlyEndMarker(
    sessionHandle,
    sessionFiles,
    cmp.missingPaths,
    cmp.absentPaths
  );
}

/** Inspect one picked zip against the indexed sessions. Returns false when unreadable. */
async function inspectOneZip(
  zip: PickedZipSource,
  indexed: IndexedSessionsResult,
  matches: Map<string, ZipMatchOutcome>,
  onMatch?: (key: string, match: ZipMatchOutcome) => void,
  onSessionFileRead?: () => void
): Promise<boolean> {
  let file: File;
  try {
    file = await zip.getFile();
  } catch (err) {
    log.info(`Skipping unreadable zip ${zip.name}:`, err);
    return false;
  }
  if (file.size === 0) return true;
  try {
    const budget = DecompressionBudget.forArchive(file.size);
    await withCappedZipEntries(
      file,
      async (entries) => {
        const files = entries.filter(isFileEntry);
        const zipFirst = await readZipFirstAction(files, budget);
        if (zipFirst === null) return;
        const candidates = indexed.index.get(bytesIndexKey(zipFirst));
        if (candidates === undefined) return;
        for (const session of candidates) {
          const identity = matchFirstAction(zipFirst, session.firstAction);
          if (identity !== 'same') continue;
          const sessionFiles = await sessionFilesOf(
            session,
            indexed,
            onSessionFileRead
          );
          if (sessionFiles === null || sessionFiles.length === 0) continue;
          const cmp = compareSessionToZipEntries(sessionFiles, files);
          const endMarkerOnly = await missesOnlyEndMarker(
            session.handle,
            sessionFiles,
            cmp
          );
          const outcome = buildOutcome(
            zip,
            file.size,
            identity,
            cmp,
            endMarkerOnly
          );
          if (isBetterZipMatch(outcome, matches.get(session.key))) {
            matches.set(session.key, outcome);
            onMatch?.(session.key, outcome);
          }
        }
      },
      PICKED_ZIP_LIMITS
    );
    return true;
  } catch (err) {
    log.info(`Skipping invalid zip ${zip.name}:`, err);
    return false;
  }
}

export const ABORTED = Symbol('aborted');

/**
 * `work`, or ABORTED as soon as `signal` aborts: an open or read that
 * never settles cannot hold a cancelled scan, and what it answers later is
 * dropped.
 */
export function unlessAborted<T>(
  work: Promise<T>,
  signal: AbortSignal | undefined
): Promise<T | typeof ABORTED> {
  if (signal === undefined) return work;
  if (signal.aborted) return Promise.resolve(ABORTED);
  return new Promise((resolve, reject) => {
    const onAbort = (): void => resolve(ABORTED);
    signal.addEventListener('abort', onAbort, { once: true });
    work.then(resolve, reject).finally(() => {
      signal.removeEventListener('abort', onAbort);
    });
  });
}

function maybeYield(checked: number, signal?: AbortSignal): Promise<void> {
  if (checked % YIELD_EVERY_ZIPS !== 0 || signal?.aborted) {
    return Promise.resolve();
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * A session marked `folder-unreadable` had a zip of its own skipped. It
 * counts as compared again only when a later zip read its folder and gave a
 * full complete match, which a skipped zip cannot beat; with a lesser match
 * the skipped zip may have been the better one, so this scan's best is not
 * known and the session stays uncompared.
 */
function restoreRetriedSessions(
  indexed: IndexedSessionsResult,
  matches: ReadonlyMap<string, ZipMatchOutcome>
): void {
  for (const [key, reason] of [...indexed.uncomparable]) {
    const match = matches.get(key);
    if (reason !== 'folder-unreadable' || match?.status !== 'complete') {
      continue;
    }
    if (match.endMarkerOnly === true) continue;
    indexed.uncomparable.delete(key);
    indexed.comparedKeys.add(key);
  }
}

/**
 * Match `sessions` against `zips` by `actions/000001.json` byte equality and
 * compare every session file against the matched zip's central directory.
 * Reads only the central directory and `actions/000001.json` per zip.
 */
export async function matchPickedZips(
  sessions: readonly MatchCandidateSession[],
  zips: readonly PickedZipSource[],
  options: MatchPickedZipsOptions = {}
): Promise<MatchRunResult> {
  const { signal, onProgress } = options;
  // A match an inspection reports after Cancel is dropped.
  const onMatch = (key: string, match: ZipMatchOutcome): void => {
    if (!signal?.aborted) options.onMatch?.(key, match);
  };
  const matches = new Map<string, ZipMatchOutcome>();
  const indexed = await indexSessions(sessions, signal, onProgress);
  const total = zips.length;
  let checked = 0;
  let unreadable = 0;
  let sessionFilesRead = 0;
  // Copies: an inspection left running after Cancel can still write into
  // the live maps, and what it answers then must not reach the caller.
  const cancelledResult = (): MatchRunResult => ({
    matches: new Map(matches),
    comparedKeys: new Set(indexed.comparedKeys),
    uncomparable: new Map(indexed.uncomparable),
    checked,
    total,
    unreadable,
    cancelled: true,
  });

  for (const zip of zips) {
    if (signal?.aborted) return cancelledResult();
    const inspected = inspectOneZip(zip, indexed, matches, onMatch, () => {
      sessionFilesRead += 1;
      if (sessionFilesRead % SESSION_FILE_PROGRESS_STEP === 0) {
        onProgress?.({ phase: 'zips', checked, total, sessionFilesRead });
      }
    });
    const ok = await unlessAborted(inspected, signal);
    if (ok === ABORTED) return cancelledResult();
    if (!ok) unreadable += 1;
    checked += 1;
    onProgress?.({ phase: 'zips', checked, total, sessionFilesRead });
    await maybeYield(checked, signal);
  }

  restoreRetriedSessions(indexed, matches);
  return {
    matches,
    comparedKeys: indexed.comparedKeys,
    uncomparable: indexed.uncomparable,
    checked,
    total,
    unreadable,
    cancelled: Boolean(signal?.aborted),
  };
}
