/**
 * Hands the recording of a scan from the page that recorded it to the page
 * that makes a splat of it: a second copy of the zip in the browser's private
 * storage, `{id}.zip`, and a record of it, `{id}.json`.
 *
 * The record is written last and makes the copy exist. It says that the zip
 * was proven in the file the person chose, which only the caller can know; so
 * the copy is never the only one, and still nothing here deletes a recorded
 * copy but for a newer one or on the caller's word.
 *
 * @see scan-handover.ts.md
 */

import { createLogger } from '../utils/logger.js';
import { heldFolderLocks, type FolderLocks } from './folder-locks.js';
import {
  type CheckedDraftFileStore,
  openDraftNamespace,
} from './opfs-draft-store.js';
import { holdLock, type LockHold } from './save-target.js';
import {
  RECORDING_DIRECTORY_LIMITS,
  withCappedZipEntries,
} from './zip-reader.js';

const log = createLogger('ScanHandover');

/** The drafts namespace of the copies, and the family of their locks. */
export const SCAN_HANDOVER = 'splat-handover';
const LOCKS = `${SCAN_HANDOVER}/`;
const PARAM = 'scan';
const VERSION = 1;
const ID = /^[A-Za-z0-9-]{1,64}$/;

/** The parts of `navigator` the hand-over needs. */
export interface ScanHandoverNavigator {
  readonly storage?: {
    readonly getDirectory?: () => Promise<FileSystemDirectoryHandle>;
  };
  readonly locks?: FolderLocks | undefined;
}

/** A copy that is there, as its record tells it. */
export interface HandedScan {
  readonly id: string;
  /** The file the person has, by the browser's name for it. */
  readonly fileName: string;
  readonly sizeBytes: number;
  /** The entries in the zip's list. */
  readonly entries: number;
  /** When it was handed over, ms since the epoch; later than every copy that
   *  was there then, also where the clock went back. */
  readonly handedAt: number;
  /** How often a splat of it was begun. */
  readonly tries: number;
  /** What writing and checking the copy took, ms. */
  readonly writeMs: number;
  /** The file of a scan no splat was begun of, whose copy this one replaced;
   *  null for none, and once the person was told. */
  readonly replaced: string | null;
}

/** The address of the page that makes the splat, which then starts it. */
export const scanAddress = (id: string): string => `/splat/?${PARAM}=${id}`;

/** The scan an address asks for, or null. */
export function askedScan(search: string): string | null {
  const id = new URLSearchParams(search).get(PARAM);
  return id !== null && ID.test(id) ? id : null;
}

/** `search` without the scan it asks for: "" or with its "?". */
export function withoutAskedScan(search: string): string {
  const params = new URLSearchParams(search);
  params.delete(PARAM);
  const rest = params.toString();
  return rest === '' ? '' : `?${rest}`;
}

const zipKey = (id: string): string => `${id}.zip`;
const recordKey = (id: string): string => `${id}.json`;
/** The id of a key that ends in `ending`; undefined for another key. */
const idOf = (key: string, ending: '.zip' | '.json'): string | undefined => {
  const id = key.endsWith(ending) ? key.slice(0, -ending.length) : '';
  return ID.test(id) ? id : undefined;
};

async function open(
  nav: ScanHandoverNavigator
): Promise<CheckedDraftFileStore | undefined> {
  // Without locks nobody could tell a copy being written from a broken one.
  if (nav.locks === undefined) return undefined;
  try {
    const root = await nav.storage?.getDirectory?.();
    return root && (await openDraftNamespace(root, SCAN_HANDOVER));
  } catch {
    return undefined;
  }
}

const hold = (nav: ScanHandoverNavigator, id: string): Promise<LockHold> =>
  holdLock(nav.locks, id, { prefix: LOCKS, withoutLocks: 'refuse' });

/** Runs `work` with the scan's lock, or not at all where another has it. */
async function withLock<T>(
  nav: ScanHandoverNavigator,
  id: string,
  work: () => Promise<T>
): Promise<T | 'held'> {
  const held = await hold(nav, id);
  if (!held.granted) return 'held';
  try {
    return await work();
  } finally {
    held.release();
    await held.released;
  }
}

/* ----- the record ----- */

const isCount = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
const isName = (s: unknown): s is string => typeof s === 'string' && s !== '';
const COUNTS = [
  'sizeBytes',
  'entries',
  'handedAt',
  'tries',
  'writeMs',
] as const;
type Fields = Record<(typeof COUNTS)[number], number> & {
  readonly fileName: string;
};
const hasFields = (
  r: Record<string, unknown>
): r is Record<string, unknown> & Fields =>
  isName(r.fileName) && COUNTS.every((name) => isCount(r[name]));

/** Null for anything but a record of `id`, one of a later version included. */
function parsed(id: string, text: string): HandedScan | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (r.version !== VERSION || r.id !== id || !hasFields(r)) return null;
  const { fileName, sizeBytes, entries, handedAt, tries, writeMs } = r;
  const replaced = isName(r.replaced) ? r.replaced : null;
  return {
    ...{ id, fileName, sizeBytes, entries, handedAt, tries, writeMs },
    replaced,
  };
}

/** `damaged`: it is there and says nothing. `failed`: it may be there. */
type RecordRead = HandedScan | 'absent' | 'failed' | 'damaged';

async function readRecord(
  store: CheckedDraftFileStore,
  id: string
): Promise<RecordRead> {
  const file = await store.read(recordKey(id));
  if (typeof file === 'string') return file;
  // A page that dies, or a disk that is full, before the first write lands
  // leaves the file empty: no record was ever written.
  if (file.size === 0) return 'absent';
  try {
    return parsed(id, await file.text()) ?? 'damaged';
  } catch {
    return 'failed';
  }
}

/** Writes the record and reads it back; what lies there then. */
async function writeRecord(
  store: CheckedDraftFileStore,
  scan: HandedScan
): Promise<RecordRead> {
  await store.put(
    recordKey(scan.id),
    JSON.stringify({ version: VERSION, ...scan })
  );
  // Read back whatever the write said: one that failed can still have landed.
  return readRecord(store, scan.id);
}

const sameRecord = (a: RecordRead, b: HandedScan): boolean =>
  typeof a !== 'string' && JSON.stringify(a) === JSON.stringify(b);

/** Every record that can be read; undefined where the storage lists none. */
async function records(
  store: CheckedDraftFileStore
): Promise<HandedScan[] | undefined> {
  const keys = await store.listKeys();
  if (keys === undefined) return undefined;
  const all: HandedScan[] = [];
  for (const key of keys) {
    const id = idOf(key, '.json');
    const read = id === undefined ? 'absent' : await readRecord(store, id);
    if (typeof read !== 'string') all.push(read);
  }
  return all.sort((a, b) => b.handedAt - a.handedAt || (a.id < b.id ? 1 : -1));
}

/* ----- the zip ----- */

/** What a zip's own list says of each entry; rejects for a file without. */
const listing = (zip: Blob): Promise<string[]> =>
  withCappedZipEntries(
    zip,
    (entries) =>
      Promise.resolve(
        entries.map((e) =>
          JSON.stringify([
            ...[e.filename, e.offset, e.compressedSize],
            ...[e.uncompressedSize, e.signature],
          ])
        )
      ),
    RECORDING_DIRECTORY_LIMITS
  );

/** The copy, where it is as large as its record says and has as many entries;
 *  `damaged` also for one that is not there. */
async function wholeZip(
  store: CheckedDraftFileStore,
  scan: HandedScan
): Promise<File | 'damaged' | 'failed'> {
  const file = await store.read(zipKey(scan.id));
  if (file === 'failed') return 'failed';
  if (file === 'absent' || file.size !== scan.sizeBytes) return 'damaged';
  try {
    return (await listing(file)).length === scan.entries ? file : 'damaged';
  } catch (err) {
    // The disk did not answer, which says nothing of the file.
    return err instanceof DOMException ? 'failed' : 'damaged';
  }
}

/* ----- deleting: only below, and only under the scan's lock ----- */

/** The record first: a crash in between leaves a zip without one, which is no
 *  copy, and never a record that promises a zip. True once both are gone. */
async function removeBoth(
  store: CheckedDraftFileStore,
  id: string
): Promise<boolean> {
  await store.remove(recordKey(id));
  if ((await readRecord(store, id)) !== 'absent') return false;
  await store.remove(zipKey(id));
  return (await store.read(zipKey(id))) === 'absent';
}

/** Removes what has no record and is written by nobody. */
async function sweep(
  nav: ScanHandoverNavigator,
  store: CheckedDraftFileStore
): Promise<void> {
  const keys = (await store.listKeys()) ?? [];
  const ids = keys.flatMap((k) => idOf(k, '.zip') ?? idOf(k, '.json') ?? []);
  for (const id of new Set(ids)) {
    if ((await readRecord(store, id)) !== 'absent') continue;
    await withLock(nav, id, async () => {
      // Its writer may have ended since.
      if ((await readRecord(store, id)) !== 'absent') return;
      await removeBoth(store, id);
      log.info('A copy that was never finished is cleared');
    });
  }
}

/** Removes the copies older than `scan`, but for one that is in use and for
 *  `but`. */
async function removeOlder(
  nav: ScanHandoverNavigator,
  store: CheckedDraftFileStore,
  scan: HandedScan,
  but: string | null = null
): Promise<void> {
  for (const { id, handedAt } of (await records(store)) ?? []) {
    if (id === scan.id || id === but || handedAt >= scan.handedAt) continue;
    await withLock(nav, id, () => removeBoth(store, id));
  }
}

/* ----- the page that records ----- */

export interface ScanToHandOver {
  /** `newScanId()`. */
  readonly id: string;
  readonly fileName: string;
  /** Proven to lie whole in the file the person chose. */
  readonly zip: Blob;
}

export const newScanId = (): string => crypto.randomUUID();

/** Why there is no copy. */
export type HandoverFailure =
  'no-storage' | 'not-a-zip' | 'not-written' | 'not-the-same' | 'no-record';

export type HandedOver =
  | { readonly kind: 'kept'; readonly scan: HandedScan }
  | { readonly kind: 'failed'; readonly why: HandoverFailure };

/** What a new scan's record says with regard to the copies that are there. */
async function besideThose(
  nav: ScanHandoverNavigator,
  store: CheckedDraftFileStore,
  now: number
): Promise<Pick<HandedScan, 'handedAt' | 'replaced'>> {
  const before = (await records(store)) ?? [];
  const inUse = await heldFolderLocks(nav.locks, LOCKS);
  const unused = before.find((s) => s.tries === 0 && !inUse.has(s.id));
  return {
    handedAt: Math.max(now, (before[0]?.handedAt ?? 0) + 1),
    replaced: unused?.fileName ?? null,
  };
}

/** Writes the copy, reads its size and list back, then writes the record. The
 *  copies that were there go once this one is complete, but for one that is in
 *  use. Never rejects. */
export async function handOverScan(
  nav: ScanHandoverNavigator,
  { id, fileName, zip }: ScanToHandOver,
  clock: { readonly now: () => number; readonly timer: () => number } = {
    now: () => Date.now(),
    timer: () => performance.now(),
  }
): Promise<HandedOver> {
  const failed = (why: HandoverFailure): HandedOver => {
    log.warn(`The scan has no copy for the splat page: ${why}`);
    return { kind: 'failed', why };
  };
  try {
    const store = await open(nav);
    if (store === undefined) return failed('no-storage');
    const done = await withLock(nav, id, async (): Promise<HandedOver> => {
      const from = clock.timer();
      const wanted = await listing(zip).catch(() => null);
      if (wanted === null) return failed('not-a-zip');
      await sweep(nav, store);
      const giveUp = async (why: HandoverFailure): Promise<HandedOver> => {
        // A record that may be there keeps its zip.
        if ((await readRecord(store, id)) === 'absent')
          await removeBoth(store, id);
        return failed(why);
      };
      if (!(await store.put(zipKey(id), zip))) return giveUp('not-written');
      const copy = await store.read(zipKey(id));
      if (typeof copy === 'string') return giveUp('not-written');
      const found =
        copy.size === zip.size ? await listing(copy).catch(() => []) : [];
      if (found.join('\n') !== wanted.join('\n')) return giveUp('not-the-same');
      const { handedAt, replaced } = await besideThose(nav, store, clock.now());
      const scan: HandedScan = {
        ...{ id, fileName, sizeBytes: zip.size, entries: wanted.length },
        ...{ handedAt, tries: 0 },
        writeMs: Math.round(clock.timer() - from),
        replaced,
      };
      if (!sameRecord(await writeRecord(store, scan), scan))
        return giveUp('no-record');
      await removeOlder(nav, store, scan);
      log.info(
        `Copied the scan for the splat page: ${(zip.size / 1e6).toFixed(1)} MB in ${(scan.writeMs / 1000).toFixed(1)} s`
      );
      return { kind: 'kept', scan };
    });
    return done === 'held' ? failed('no-storage') : done;
  } catch (err) {
    log.warn('The hand-over broke off:', err);
    return failed('not-written');
  }
}

/** Clears what a page that died left half written. Never rejects. */
export async function clearBrokenHandOvers(
  nav: ScanHandoverNavigator
): Promise<void> {
  try {
    const store = await open(nav);
    if (store !== undefined) await sweep(nav, store);
  } catch (err) {
    log.warn('Broken copies could not be cleared:', err);
  }
}

/* ----- the page that makes the splat ----- */

export type FoundScan =
  | { readonly kind: 'found'; readonly scan: HandedScan }
  /** `fileName`: null where the record itself says nothing. */
  | {
      readonly kind: 'damaged';
      readonly id: string;
      readonly fileName: string | null;
    }
  /** `gone`: only for a scan that was asked for. `unreadable`: there may be
   *  one, but the storage did not tell. */
  | { readonly kind: 'none' | 'gone' | 'unreadable' };

/** The record of the copy `asked` for, else of the newest, or why there is none
 *  to look at. */
async function wantedRecord(
  store: CheckedDraftFileStore,
  asked: string | null
): Promise<HandedScan | FoundScan> {
  if (asked !== null) {
    const its = await readRecord(store, asked);
    if (its === 'failed') return { kind: 'unreadable' };
    if (its === 'damaged') return { kind: its, id: asked, fileName: null };
    if (its !== 'absent') return its;
  }
  const all = await records(store);
  if (all === undefined) return { kind: 'unreadable' };
  return all[0] ?? noneFor(asked);
}
const noneFor = (asked: string | null): FoundScan => ({
  kind: asked === null ? 'none' : 'gone',
});

/** The copy `asked` for, else the newest; clears broken ones, and those older
 *  than it. Never rejects. */
export async function findScan(
  nav: ScanHandoverNavigator,
  asked: string | null
): Promise<FoundScan> {
  try {
    const store = await open(nav);
    if (store === undefined) return noneFor(asked);
    await sweep(nav, store);
    const scan = await wantedRecord(store, asked);
    if ('kind' in scan) return scan;
    const zip = await wholeZip(store, scan);
    if (zip === 'failed') return { kind: 'unreadable' };
    const { id, fileName } = scan;
    if (zip === 'damaged') return { kind: 'damaged', id, fileName };
    await removeOlder(nav, store, scan, asked);
    return { kind: 'found', scan };
  } catch {
    return { kind: 'unreadable' };
  }
}

/** A copy in use: no other page removes or takes it until `letGo`. */
export interface TakenScan {
  readonly kind: 'taken';
  readonly scan: HandedScan;
  readonly file: File;
  /** Counts a try, before anything is done that could end the page. False
   *  where it could not be noted. */
  noteTry(): Promise<boolean>;
  /** Deletes the copy for good; false where something of it is left. */
  remove(): Promise<boolean>;
  letGo(): Promise<void>;
}

/** `held`: another page has it. */
export async function takeScan(
  nav: ScanHandoverNavigator,
  id: string
): Promise<
  TakenScan | { readonly kind: 'held' | 'gone' | 'damaged' | 'unreadable' }
> {
  let held: LockHold | null = null;
  const letGo = async (): Promise<void> => {
    held?.release();
    await held?.released;
  };
  const without = async (kind: 'gone' | 'damaged' | 'unreadable') => {
    await letGo();
    return { kind };
  };
  try {
    const store = await open(nav);
    if (store === undefined) return { kind: 'gone' };
    held = await hold(nav, id);
    if (!held.granted)
      return { kind: held.unanswered === true ? 'unreadable' : 'held' };
    let scan = await readRecord(store, id);
    if (scan === 'absent') return await without('gone');
    if (scan === 'failed') return await without('unreadable');
    if (scan === 'damaged') return await without('damaged');
    const zip = await wholeZip(store, scan);
    if (zip === 'damaged') return await without('damaged');
    if (zip === 'failed') return await without('unreadable');
    const file = new File([zip], scan.fileName, { type: 'application/zip' });
    const first = scan;
    return {
      ...{ kind: 'taken', scan: first, file, letGo },
      async noteTry() {
        const was = typeof scan === 'string' ? first : scan;
        const next = { ...was, tries: was.tries + 1, replaced: null };
        const there = await writeRecord(store, next);
        if (!sameRecord(there, next)) return false;
        scan = next;
        return true;
      },
      remove: () => removeBoth(store, id).catch(() => false),
    };
  } catch {
    return without('unreadable');
  }
}

/** Deletes a copy that no page has in use; false where something is left of
 *  it. Never rejects. */
export async function removeScan(
  nav: ScanHandoverNavigator,
  id: string
): Promise<boolean> {
  try {
    const store = await open(nav);
    if (store === undefined) return false;
    return (await withLock(nav, id, () => removeBoth(store, id))) === true;
  } catch {
    return false;
  }
}

/** The person was told which unused scan this one replaced. */
export async function noteReplacedTold(
  nav: ScanHandoverNavigator,
  id: string
): Promise<void> {
  try {
    const store = await open(nav);
    if (store === undefined) return;
    await withLock(nav, id, async () => {
      const scan = await readRecord(store, id);
      if (typeof scan !== 'string')
        await writeRecord(store, { ...scan, replaced: null });
    });
  } catch {
    // Then it is told once more.
  }
}
