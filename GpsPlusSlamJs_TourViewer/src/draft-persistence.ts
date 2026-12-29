/**
 * Reading and writing an authoring draft through a key-addressed file
 * store. The RULES about drafts are in `authoring-draft.ts`; this is the
 * shape on disk.
 *
 * ONE FILE PER OBJECT, append-only. Rewriting a whole draft on every
 * placement would be O(n squared) bytes on the main thread during a live
 * XR session, and the full-resolution placed photo (deferred to its own
 * round) is about to make each object an order of magnitude bigger. Per
 * object it is O(1) - and it means a file that fails to write, or reads
 * back corrupt, costs exactly that one object instead of the walk.
 *
 * VALIDATION IS THE MANIFEST'S OWN. A draft object is checked by the
 * framework's `parseTourObject`, which shares its field rules with the
 * manifest's blocks - so a draft can never hold something the finish
 * would later reject. A record is written by the framework's
 * `tourObjectRecord` (format 4: the block, a picture's asset entry, the
 * geo pose and the station), never as the in-memory object. Writing a second
 * validator here is how the two would come to disagree about what a tour
 * object is.
 */

import {
  parseTourObject,
  TOUR_OBJECT_RECORD_FORMAT,
  tourObjectRecord,
  type TourObject,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import type { TourAsset } from "gps-plus-slam-app-framework/ar/tour-assets";
import { tourMediaTypeOf } from "gps-plus-slam-app-framework/ar/tour-media";
import { isWritableQrLevelId } from "gps-plus-slam-app-framework/ar/qr/qr-level-archive";
import type { DraftFileStore } from "gps-plus-slam-app-framework/storage";

import {
  mergeBases,
  withBaseKey,
  withoutOlderAway,
  type AuthoringDraft,
  type DraftBase,
} from "./authoring-draft.js";
import {
  parseVisitLogEntry,
  serializeVisitLogEntry,
  type VisitLogEntry,
} from "./visit-log.js";

/** The draft's one non-object file: the tour it belongs to, the printed
 *  size, and the measured level. */
/**
 * The file that decides whether a draft EXISTS: no meta, no draft.
 *
 * IT IS ALSO THE COMMIT POINT FOR A REJECTION. Writing this file with an
 * id in `rejected` is the single moment the discard becomes true; the
 * object deletes that follow are housekeeping and may fail, be
 * interrupted, or never run at all without changing what the next read
 * sees. Nothing is deleted before this write lands, so the window costs
 * nothing in either direction.
 *
 * The ordering it replaces, and why: this file used to be deleted FIRST,
 * so a reload racing a discard found no draft at all - a race live at
 * about one run in six. Deleting it first meant emptying the
 * whole namespace, which is what made a discard delete pins placed
 * seconds earlier; removing that shape inverted the guarantee,
 * because the discard then rewrote this file and deleted afterwards, and
 * a reload in between was offered the draft it had just rejected. Neither
 * shape was safe in both directions. This one is: the old lost work, the
 * next resurrected a rejection, and a single authoritative write does
 * neither.
 *
 * That second shape's window had a THIRD state, not just "kept" and "discarded", and
 * it is worth naming because the commit point is what removes it: the
 * rewritten meta dropped the rejected level (`recordMeta` writes the
 * code in hand, which is null right after a fresh open), so a tab
 * closing between that write and the deletes left a draft with its objects
 * and NO measurement - offered, restorable, and with Finish still refused
 * until the creator walked back to the poster. Now that same interruption
 * leaves the objects rejected, so nothing is offered at all.
 */
export const META_KEY = "meta";
/**
 * The draft's codes (plan M3b): the code in hand and every code the
 * hosted zip does not hold yet, as the tour document's draft record
 * (`tour-document-draft.ts`'s `codesRecord`, written by its listener
 * whenever the codes change). Its own file, not a field of the meta: the
 * meta is the commit point of a rejection and the codes change with
 * every measurement and settle. A draft without the file has no codes; a
 * file that does not read costs the codes, never the walk.
 */
export const CODES_KEY = "codes";
/** The settings record's file in a draft namespace, on both pages
 *  (`tour-document-draft.ts` writes and reads it). Not a prefix this
 *  module reads as objects, so the objects' reader skips it. */
export const SETTINGS_KEY = "settings";
/**
 * The settings record's entry in a meta's `rejected` list: "Delete it"
 * throws the record away with the objects, so the commit point names it
 * too, and both pages refuse a record the meta rejects
 * (`readSettingsText`). Not a valid object id (ids never hold a colon,
 * `TOUR_ID_PATTERN`), so no object of a tour can share it. Pruned like
 * an object's id: kept in the list while the record's file is on disk.
 */
export const SETTINGS_REJECTED = ":settings";
/** The codes record's entry in a meta's `rejected` list, by the settings
 *  record's rule (`SETTINGS_REJECTED`): "Delete it" names it, and
 *  `readDraftCodes` reads no codes the meta rejects. */
export const CODES_REJECTED = ":codes";
const OBJECT_PREFIX = "object:";
const PHOTO_PREFIX = "photo:";
const DELETED_PREFIX = "deleted:";
const VISIT_PREFIX = "visit:";
const BASE_PREFIX = "base:";
/** A file brought into the tour here (`BroughtFile`): its record, and its
 *  bytes. */
const FILE_PREFIX = "file:";
const FILE_BYTES_PREFIX = "file-bytes:";
const ENTRY_PREFIXES = [
  FILE_PREFIX,
  FILE_BYTES_PREFIX,
  OBJECT_PREFIX,
  PHOTO_PREFIX,
  DELETED_PREFIX,
  VISIT_PREFIX,
  BASE_PREFIX,
];

/** The entry of a meta's `rejected` list that covers the file `key`: an
 *  object's or a visit's id, or a whole record's; undefined for a file no
 *  entry covers (the meta). By the prefix that MATCHED, never by the first
 *  colon: a prefix without one would turn every delete into a no-op. */
export function draftEntryOf(key: string): string | undefined {
  if (key === SETTINGS_KEY) return SETTINGS_REJECTED;
  if (key === CODES_KEY) return CODES_REJECTED;
  const prefix = ENTRY_PREFIXES.find((p) => key.startsWith(p));
  return prefix === undefined ? undefined : key.slice(prefix.length);
}

/** `draftEntryOf`, for a file that is a version of its entry by itself: a
 *  photo's or a brought file's bytes without their record (a write that
 *  failed half way) and a base are none. */
export function draftRecordOf(key: string): string | undefined {
  return [PHOTO_PREFIX, FILE_BYTES_PREFIX, BASE_PREFIX].some((prefix) =>
    key.startsWith(prefix),
  )
    ? undefined
    : draftEntryOf(key);
}

/** An object's base (M6 E2p): its known versions (`DraftBase`) as JSON.
 *  Its own file, so a draft from before E2p reads unchanged. */
function baseKey(id: string): string {
  return `${BASE_PREFIX}${id}`;
}

/** A placed object's file key. */
export function objectKey(id: string): string {
  return `${OBJECT_PREFIX}${id}`;
}

/** A placed photo's bytes. Separate from its record so the JSON stays
 *  small and a failed photo write does not cost the pin beside it. */
export function photoKey(id: string): string {
  return `${PHOTO_PREFIX}${id}`;
}

/** A brought file's record key; its id is its asset's. */
export function fileKey(id: string): string {
  return `${FILE_PREFIX}${id}`;
}

/** A brought file's bytes, apart from its record as a photo's are. */
export function fileBytesKey(id: string): string {
  return `${FILE_BYTES_PREFIX}${id}`;
}

/** A file brought into the tour on this page, which its zip does not hold
 *  yet. */
export interface BroughtFile {
  readonly asset: TourAsset;
  readonly blob: Blob;
  /** What it was called where it was chosen. */
  readonly name: string;
  /** A video's poster, another brought file. */
  readonly posterId?: string;
}

/** A deletion's file key (a tombstone, authoring plan 2026-09-28-0953
 *  §3.4). Its own file for the reason each object has one: the meta is
 *  rewritten from memory on every mint and finish, and a list kept there
 *  would lose the deletions a not-yet-restored draft holds. */
export function deletedKey(id: string): string {
  return `${DELETED_PREFIX}${id}`;
}

/**
 * One AR visit's log (`visit-log.ts`, authoring plan 2026-09-28-0953 M3b):
 * its walk and the codes it measured, for the summary after Finish. Its
 * own file per visit, written at the visit's settle, for the reason each
 * object has one: a visit settled again rewrites only itself, and a file
 * that reads back corrupt costs that visit, not the others. Its id is the
 * visit id, which never collides with an object id (`newVisitId`).
 */
export function visitKey(visitId: string): string {
  return `${VISIT_PREFIX}${visitId}`;
}

/**
 * Delete every file of one id: the record, the bytes and a tombstone -
 * or, for a visit id, the visit's log.
 *
 * Callers reject a LIST of ids, and an id is up to three files. None is a
 * failure when it is not there: a pin has no photo, a placement has no
 * tombstone, and a caller should not have to know which ever reached disk.
 */
export async function removeDraftObject(
  store: DraftFileStore,
  id: string,
): Promise<void> {
  await store.remove(objectKey(id));
  await store.remove(photoKey(id));
  await store.remove(deletedKey(id));
  await store.remove(visitKey(id));
  await store.remove(baseKey(id));
  await store.remove(fileKey(id));
  await store.remove(fileBytesKey(id));
}

/** Delete the files of one entry of a meta's `rejected` list
 *  (`draftEntryOf`): a whole record's one, or an id's. */
export async function removeDraftEntry(
  store: DraftFileStore,
  id: string,
): Promise<void> {
  if (id === SETTINGS_REJECTED) return store.remove(SETTINGS_KEY);
  if (id === CODES_REJECTED) return store.remove(CODES_KEY);
  return removeDraftObject(store, id);
}

/** The files entry `id` may have, without its base, in the order
 *  `copyDraftEntry` writes them. */
function entryFiles(id: string): string[] {
  if (id === SETTINGS_REJECTED) return [SETTINGS_KEY];
  if (id === CODES_REJECTED) return [CODES_KEY];
  return [
    photoKey(id),
    deletedKey(id),
    objectKey(id),
    visitKey(id),
    fileBytesKey(id),
    fileKey(id),
  ];
}

/** Remove `keys` from `store`; whether they are gone. A removal never says
 *  that it failed, so each file is asked for after it (the entry only, not
 *  its bytes, and never the folder's list: that would be read once per entry
 *  of a move). One that cannot be asked for may still be there. */
async function removeAndCheck(
  store: DraftFileStore,
  keys: readonly string[],
): Promise<boolean> {
  let gone = true;
  for (const key of keys) {
    await store.remove(key);
    const left = await store.getBlob(key).then(
      (blob) => blob !== undefined,
      () => true,
    );
    if (left) gone = false;
  }
  return gone;
}

/**
 * Make entry `id` of `to` the one `from` holds in its files `listed`;
 * whether that landed. `to` may hold a version of its own, which must be
 * there until the copied one is: a read that fails, a full disk and a tab
 * closed at any point leave one of the two, whole.
 *   1. everything is read; what does not read leaves `to` alone;
 *   2. `to`'s own base goes: beside the copied record it could call that
 *      one replaced, and no base is never superseded. One that does not go
 *      leaves `to` alone too;
 *   3. the files are written, a photo's bytes before the record that needs
 *      them (one id is one capture, so they fit `to`'s record too) and a
 *      tombstone before the record it outranks;
 *   4. what else `to` had for the entry goes. Not a photo's bytes under a
 *      copied record: `from` may lack its own, and an unused file costs only
 *      its space. A file that does not go may outrank the copied one (a
 *      tombstone does), so the copy then has not landed;
 *   5. the copied base is written. One that does not land is as good as none,
 *      so it does not count.
 */
export async function copyDraftEntry(
  from: DraftFileStore,
  to: DraftFileStore,
  id: string,
  listed: readonly string[],
): Promise<boolean> {
  const files: [string, string | Blob][] = [];
  for (const key of entryFiles(id).filter((k) => listed.includes(k))) {
    const data = await (
      key === photoKey(id) || key === fileBytesKey(id)
        ? from.getBlob(key)
        : from.getText(key)
    ).catch(() => undefined);
    if (data === undefined) return false;
    files.push([key, data]);
  }
  if (!(await removeAndCheck(to, [baseKey(id)]))) return false;
  for (const [key, data] of files) {
    if (!(await to.put(key, data))) return false;
  }
  const copied = new Set(files.map(([key]) => key));
  if (copied.has(objectKey(id))) copied.add(photoKey(id));
  if (copied.has(fileKey(id))) copied.add(fileBytesKey(id));
  const others = entryFiles(id).filter((key) => !copied.has(key));
  const alone = await removeAndCheck(to, others);
  if (listed.includes(baseKey(id))) {
    const base = await from.getText(baseKey(id)).catch(() => undefined);
    if (base !== undefined) await to.put(baseKey(id), base);
  }
  return alone;
}

/** Remove `id`'s base alone; whether it is gone. For a record nobody has a
 *  base for: an older one beside it could call it replaced, and a record
 *  without one is never superseded. */
export function removeDraftBase(
  store: DraftFileStore,
  id: string,
): Promise<boolean> {
  return removeAndCheck(store, [baseKey(id)]);
}

/**
 * Record a placement or an edit, and - when `seen` is given - that this
 * device saw that version of the object hosted: the tour as the
 * page opened it. `known`: every other version the page knows of (what it
 * built, what an earlier visit noted). They are added too, since a note of
 * one that failed took the base away, and a base without it calls this edit
 * replaced. The result is the record's write: a base that did not
 * land is removed, and a record without one is never called replaced. One that
 * does not go either makes it false: an older base beside the new record
 * calls it replaced, and the next open leaves the edit out. Both writes
 * run at once; callers queue an id's writes, so the base's read and write
 * are not raced.
 */
export async function writeDraftEdit(
  store: DraftFileStore,
  object: TourObject,
  blob: Blob | undefined,
  seen: string | undefined,
  known?: DraftBase,
): Promise<boolean> {
  const versions =
    seen === undefined ? known : withBaseKey(known, "seen", seen);
  const [wrote, based] = await Promise.all([
    writeDraftObject(store, object, blob),
    versions === undefined
      ? Promise.resolve(true)
      : addDraftBaseKeys(store, object.id, versions),
  ]);
  return wrote && (based || removeDraftBase(store, object.id));
}

/**
 * A LIVE record of `object` (`writeDraftEdit`), then - once it landed - its
 * id's tombstone removed. The object exists on the page, so a tombstone an
 * older draft left for the id is stale, and `readDraft` lets a tombstone
 * outrank a record: the next read would offer to delete what was just
 * edited. In this order, as an undo of a delete writes them: a crash
 * between the two leaves the object deleted, never half restored. A
 * record that did not land leaves the tombstone, which is then the only
 * thing the draft holds for the id. Both drafts write their live records
 * through this (the phone's and the desktop editor's).
 */
export async function writeDraftLiveRecord(
  store: DraftFileStore,
  object: TourObject,
  blob: Blob | undefined,
  seen: string | undefined,
  known?: DraftBase,
): Promise<boolean> {
  const wrote = await writeDraftEdit(store, object, blob, seen, known);
  if (wrote) await removeDraftDeletion(store, object.id);
  return wrote;
}

/** Parse a stored base; `undefined` for anything else, which then
 *  behaves as no base (never superseded - the safe direction). */
export function parseDraftBase(
  text: string | undefined,
): DraftBase | undefined {
  if (text === undefined || text === "") return undefined;
  try {
    const value: unknown = JSON.parse(text);
    if (value === null || typeof value !== "object") return undefined;
    const { seen, written } = value as Record<string, unknown>;
    const strings = (v: unknown): v is string[] =>
      Array.isArray(v) && v.every((k) => typeof k === "string");
    if (!strings(seen) || !strings(written)) return undefined;
    return seen.length + written.length === 0 ? undefined : { seen, written };
  } catch {
    return undefined;
  }
}

/** Write an object's whole base (M6 E2c): the desktop editor's draft
 *  moving a record to a new namespace with the versions it knows. */
export async function writeDraftBase(
  store: DraftFileStore,
  id: string,
  base: DraftBase,
): Promise<boolean> {
  return store.put(baseKey(id), JSON.stringify(base));
}

/** Add one key to an object's base, as `addDraftBaseKeys`. */
export function addDraftBaseKey(
  store: DraftFileStore,
  id: string,
  list: keyof DraftBase,
  key: string,
): Promise<boolean> {
  return addDraftBaseKeys(store, id, withBaseKey(undefined, list, key));
}

/** Note that this device wrote version `key` of `id` into a tour file;
 *  whether the record beside it is safe from it: the base has the version, or
 *  there is no base. An older one that stayed would call the record replaced
 *  once that file is the hosted one. */
export async function noteDraftBuilt(
  store: DraftFileStore,
  id: string,
  key: string,
): Promise<boolean> {
  return (
    (await addDraftBaseKey(store, id, "written", key)) ||
    removeDraftBase(store, id)
  );
}

/** Note that version `key` of `id` was seen hosted, in a file that may be
 *  newer than this device's own one without the object (`withoutOlderAway`);
 *  written as `addDraftBaseKey` writes. */
export function noteDraftHosted(
  store: DraftFileStore,
  id: string,
  key: string,
  newer = false,
): Promise<boolean> {
  return changeDraftBase(store, id, (base) =>
    withBaseKey(base && withoutOlderAway(base, key, newer), "seen", key),
  );
}

/** Add `keys` to an object's base (`changeDraftBase`). */
function addDraftBaseKeys(
  store: DraftFileStore,
  id: string,
  keys: DraftBase,
): Promise<boolean> {
  return changeDraftBase(store, id, (base) => mergeBases(base, keys));
}

/** Change an object's base, read and written in place, in one write; an
 *  unchanged one writes nothing, and a base that cannot be read or written is
 *  removed. */
async function changeDraftBase(
  store: DraftFileStore,
  id: string,
  change: (base: DraftBase | undefined) => DraftBase | undefined,
): Promise<boolean> {
  try {
    const before = parseDraftBase(await store.getText(baseKey(id)));
    const after = change(before);
    if (after === before) return true;
    if (await store.put(baseKey(id), JSON.stringify(after))) return true;
  } catch {
    // Its other keys are unknown: gone with it, below.
  }
  // An older base left beside a newer record could call this device's own
  // work "replaced"; no base is never superseded.
  await store.remove(baseKey(id));
  return false;
}

/**
 * Record that `id` was deleted, then remove its record and bytes.
 *
 * THE TOMBSTONE IS THE COMMIT POINT, like the meta is for a rejection: it
 * is written first, and `readDraft` lets it outrank a record still on
 * disk, so a crash between the two steps leaves a deletion rather than an
 * object that comes back. A tombstone that did not land is reported and
 * the record is left alone - removing it then would lose the object from
 * the draft without recording that it was deleted on purpose.
 */
export async function writeDraftDeletion(
  store: DraftFileStore,
  id: string,
): Promise<boolean> {
  if (!(await store.put(deletedKey(id), "1"))) return false;
  await store.remove(objectKey(id));
  await store.remove(photoKey(id));
  return true;
}

/**
 * Take back a deletion: remove `id`'s tombstone (an Undo, M4).
 * A record written for the id BEFORE this call (an edited object's) then
 * counts again; until then the tombstone outranks it, so an Undo cut short
 * leaves the object deleted rather than half restored.
 */
export async function removeDraftDeletion(
  store: DraftFileStore,
  id: string,
): Promise<boolean> {
  await store.remove(deletedKey(id));
  return true;
}

/** A level file a draft keeps: its id and text. */
interface DraftLevel {
  readonly id: string;
  readonly json: string;
}

/** What the codes file holds (`CODES_KEY`). */
export interface DraftCodes {
  /** The code in hand, or null. */
  readonly level: DraftLevel | null;
  /** Every code this page measured or changed that the hosted zip does
   *  not hold yet (code book refactor plan M4c-1), `level` among them. */
  readonly levels: readonly DraftLevel[];
}

/** No codes: a draft without the codes file, or one that does not read. */
export const NO_CODES: DraftCodes = { level: null, levels: [] };

/** What the meta file holds. */
export interface DraftMeta {
  tourUrl: string;
  sizeM: number;
  /**
   * Object ids the creator has thrown away, which `readDraft` refuses
   * whether or not their files are still on disk.
   *
   * OPTIONAL, and absent from every meta file already on a device. It is
   * PRUNED rather than accumulated: `readDraft` hands back only the ids
   * that still have files, and the next meta write stores that shorter
   * list, so it cannot grow for the life of a tour.
   */
  rejected?: readonly string[];
}

/**
 * The rejected ids in a meta value, ignoring anything that is not a
 * string.
 *
 * WHICH WAY THIS FAILS IS THE DECISION. A list that does not read is
 * treated as NO rejection, never as a total one: hiding objects the
 * creator never discarded is silent data loss, the failure this feature
 * has produced four times, while offering a discarded draft a second time
 * costs a prompt with a "Delete it" button on it.
 */
export function rejectedIdsOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((id): id is string => typeof id === "string");
}

/** The store's meta, or undefined when it is missing or does not read as
 *  one (`isMeta`, the rule `readDraft` reads it by). Its `rejected` is the
 *  raw value: read the list through `metaRejectedIds`. */
export async function storedMeta(
  store: DraftFileStore,
): Promise<DraftMeta | undefined> {
  const text = await store.getText(META_KEY);
  if (text === undefined) return undefined;
  try {
    const parsed: unknown = JSON.parse(text);
    return isMeta(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/** Every id the store's meta rejects; none when there is no meta or it
 *  does not read (`rejectedIdsOf`'s rule). */
export async function metaRejectedIds(
  store: DraftFileStore,
): Promise<string[]> {
  return rejectedIdsOf((await storedMeta(store))?.rejected);
}

/**
 * The settings record's text, or undefined when there is none or the
 * meta rejects it (`SETTINGS_REJECTED`): a record "Delete it" threw away
 * is inert whether or not its file is still on disk. A meta that does
 * not read rejects nothing (`rejectedIdsOf`'s rule). The meta is asked
 * after the record is read, so a rejection that lands meanwhile counts.
 */
export async function readSettingsText(
  store: DraftFileStore,
): Promise<string | undefined> {
  const text = await store.getText(SETTINGS_KEY);
  const rejected = await metaRejectedIds(store);
  return rejected.includes(SETTINGS_REJECTED) ? undefined : text;
}

/** Validate one object by the manifest's own rules. Returns null for
 *  anything the finish would later refuse - a truncated file, a record
 *  written by an older version of this app. */
export function parseDraftObject(text: string): TourObject | null {
  try {
    return parseTourObject(JSON.parse(text));
  } catch {
    return null;
  }
}

/**
 * Whether the draft in `store` was PROVED to be written by an older version
 * of this app - the only draft the refusal of an older-format tour may
 * delete. A refused older copy and the current copy of the same tour carry
 * the same tour id, so they share a draft key, and the draft under it may
 * be the current copy's unsaved work.
 *
 * A meta this version wrote carries `format` (`writeDraftMeta`): such a
 * draft is this version's, whatever its object records - work on a draft
 * that placed no new object (a restore, a measured code, a deletion)
 * leaves only the older version's records in it. Those writes do not all
 * write the meta themselves (a deletion writes a tombstone only), so the
 * phone's draft stamps it once per open (`creator-draft.ts` `present`),
 * before any such work can reach the draft. Without that stamp the
 * proof is the object records: each one this version writes carries
 * `format` (`TOUR_OBJECT_RECORD_FORMAT`, `tourObjectRecord`); the field
 * came with format 4.0, so an older version's record carries none. Proved
 * older: no stamped meta, at least one object record, and every one reads
 * as a JSON object whose `format` is absent or lower. Anything else is NOT
 * decidable and reads false - a record of this format or a newer one, a
 * draft with no object records (a meta, visits or deletions alone), a
 * record that does not read (truncated, or unreadable). Such a draft is
 * never deleted by a refusal; it stays until its own tour opens.
 */
export async function isOlderVersionDraft(
  store: DraftFileStore,
): Promise<boolean> {
  if (!isOlderFormat(parsedFormat(await store.getText(META_KEY)))) {
    return false;
  }
  const records = (await store.keys()).filter((key) =>
    key.startsWith(OBJECT_PREFIX),
  );
  if (records.length === 0) return false;
  for (const key of records) {
    const format = parsedFormat(await store.getText(key));
    if (format === UNREADABLE || !isOlderFormat(format)) return false;
  }
  return true;
}

/**
 * Empty a draft whose meta an older format wrote, as its tour opens; whether
 * it did. No reader for an older format exists, and a refusal reaches
 * neither the sample's draft (its rebuilt file is never refused) nor one
 * holding only frames (`isOlderVersionDraft` proves neither), so such a
 * draft would restore half a tour: its object records read, its frames do
 * not. Unlike a refusal the meta alone decides: the open is of a file this
 * version reads, so the draft's work cannot be restored into it. Only a
 * stamped format decides: an unstamped meta names no format, and its frames
 * are dropped on read as any older frame is. No meta, or one that does not
 * read, keeps the draft (`readDraft` reads nothing without a meta). A store
 * that fails keeps it too.
 */
export async function discardOlderFormatDraft(
  store: DraftFileStore,
): Promise<boolean> {
  try {
    const format = parsedFormat(await store.getText(META_KEY));
    if (typeof format !== "number" || format >= TOUR_OBJECT_RECORD_FORMAT) {
      return false;
    }
    await store.clear(META_KEY);
    return true;
  } catch {
    return false;
  }
}

/** A file that does not read as a JSON object (`parsedFormat`). */
const UNREADABLE = Symbol("unreadable");

/** The `format` field of a stored JSON object; `UNREADABLE` for a file
 *  that is missing or is no JSON object. */
function parsedFormat(text: string | undefined): unknown {
  if (text === undefined) return UNREADABLE;
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return UNREADABLE;
    }
    return (value as Record<string, unknown>)["format"];
  } catch {
    return UNREADABLE;
  }
}

/** Whether a `format` field (or a file that does not read) says an older
 *  version wrote it: absent, unreadable, or a number below this one's. */
function isOlderFormat(format: unknown): boolean {
  return (
    format === undefined ||
    format === UNREADABLE ||
    (typeof format === "number" && format < TOUR_OBJECT_RECORD_FORMAT)
  );
}

/**
 * Record the tour, the printed size and the rejections, stamped with this
 * version's format (`isOlderVersionDraft`: a draft this version wrote the
 * meta of is never an older version's).
 */
export async function writeDraftMeta(
  store: DraftFileStore,
  meta: DraftMeta,
): Promise<boolean> {
  return store.put(
    META_KEY,
    JSON.stringify({ ...meta, format: TOUR_OBJECT_RECORD_FORMAT }),
  );
}

/** Record the draft's codes, whole. */
export async function writeDraftCodes(
  store: DraftFileStore,
  codes: DraftCodes,
): Promise<boolean> {
  return store.put(CODES_KEY, JSON.stringify(codes));
}

/**
 * The codes in the codes file's value: each field checked on its own, so a
 * level that does not read costs the measurement and an entry of `levels`
 * that does not read costs itself. A value without `levels` keeps its one
 * `level` as the list.
 */
function codesOf(value: unknown): DraftCodes {
  if (typeof value !== "object" || value === null) return NO_CODES;
  const record = value as Record<string, unknown>;
  const level = isLevel(record["level"]) ? (record["level"] ?? null) : null;
  const levels = Array.isArray(record["levels"])
    ? (record["levels"] as unknown[]).filter(
        (l): l is DraftLevel => l !== null && isLevel(l),
      )
    : level === null
      ? []
      : [level];
  return { level, levels };
}

/**
 * Read the draft's codes: the codes file only. The code fields an older
 * meta carried are not read (debug-captures plan M3b, D5: no old drafts
 * to carry over). None when the file is missing or does not read, or
 * the meta rejects it (`CODES_REJECTED`; asked last, as in
 * `readSettingsText`).
 */
export async function readDraftCodes(
  store: DraftFileStore,
): Promise<DraftCodes> {
  const text = await store.getText(CODES_KEY);
  if (text === undefined) return NO_CODES;
  if ((await metaRejectedIds(store)).includes(CODES_REJECTED)) return NO_CODES;
  try {
    return codesOf(JSON.parse(text));
  } catch {
    return NO_CODES;
  }
}

/** Record one placement. The photo's bytes go in their own file. */
export async function writeDraftObject(
  store: DraftFileStore,
  object: TourObject,
  blob?: Blob,
): Promise<boolean> {
  const wroteObject = await store.put(
    objectKey(object.id),
    JSON.stringify(tourObjectRecord(object)),
  );
  if (blob === undefined) return wroteObject;
  const wrotePhoto = await store.put(photoKey(object.id), blob);
  return wroteObject && wrotePhoto;
}

/**
 * Record a file brought into the tour: its bytes, then the record that needs
 * them, so a crash in between leaves bytes nobody names and never a record of
 * a file that is not there.
 */
export async function writeDraftFile(
  store: DraftFileStore,
  { asset, blob, name, posterId }: BroughtFile,
): Promise<boolean> {
  return (
    (await store.put(fileBytesKey(asset.id), blob)) &&
    (await store.put(
      fileKey(asset.id),
      JSON.stringify({
        asset,
        name,
        ...(posterId === undefined ? {} : { posterId }),
      }),
    ))
  );
}

/** Whether `item` is an asset the format takes: its path `content/<id>.<ext>`
 *  of an extension of its kind. */
export function readsAsAsset(item: unknown): item is TourAsset {
  const a = item as Partial<Record<keyof TourAsset, unknown>> | null;
  if (
    typeof a?.id !== "string" ||
    typeof a.path !== "string" ||
    typeof a.kind !== "string"
  ) {
    return false;
  }
  const ext = a.path.slice(a.path.lastIndexOf(".") + 1);
  return (
    a.path === `content/${a.id}.${ext}` && tourMediaTypeOf(ext)?.kind === a.kind
  );
}

/** A brought file's record as stored under `id`, without its bytes; null for
 *  one that does not read. */
function parseBroughtFile(
  text: string,
  id: string,
): Omit<BroughtFile, "blob"> | null {
  try {
    const value: unknown = JSON.parse(text);
    if (value === null || typeof value !== "object") return null;
    const { asset, name, posterId } = value as Record<string, unknown>;
    if (!readsAsAsset(asset) || asset.id !== id) return null;
    return {
      asset,
      name: typeof name === "string" ? name : "",
      ...(typeof posterId === "string" ? { posterId } : {}),
    };
  } catch {
    return null;
  }
}

/** The files brought in among `keys`, minus rejected ids, in the order of
 *  their ids. One whose record or bytes do not read costs itself. The bytes
 *  are copied into memory, as a photo's are (`readDraft`). */
async function readFiles(
  store: DraftFileStore,
  keys: readonly string[],
  rejected: ReadonlySet<string>,
  failed: (id: string) => () => undefined,
): Promise<{ files: BroughtFile[]; unread: number }> {
  const files: BroughtFile[] = [];
  let unread = 0;
  for (const key of keys) {
    if (!key.startsWith(FILE_PREFIX)) continue;
    const id = key.slice(FILE_PREFIX.length);
    if (rejected.has(id)) continue;
    const didNotRead = failed(id);
    const text = await store.getText(key).catch(didNotRead);
    const record = text === undefined ? null : parseBroughtFile(text, id);
    const stored = await store.getBlob(fileBytesKey(id)).catch(didNotRead);
    const bytes = await stored?.arrayBuffer().catch(didNotRead);
    if (record === null || stored === undefined || bytes === undefined) {
      unread += 1;
      continue;
    }
    files.push({ ...record, blob: new Blob([bytes], { type: stored.type }) });
  }
  files.sort((a, b) => a.asset.id.localeCompare(b.asset.id));
  return { files, unread };
}

/** Record one AR visit's log (one file per visit; a visit settled again
 *  replaces its file). */
export async function writeDraftVisit(
  store: DraftFileStore,
  entry: VisitLogEntry,
): Promise<boolean> {
  return store.put(visitKey(entry.visitId), serializeVisitLogEntry(entry));
}

/** What a read gives back: the draft's rules-facing shape, plus the photo
 *  bytes keyed by object id so the finish can write them as content. */
export interface StoredDraft {
  draft: AuthoringDraft;
  photos: ReadonlyMap<string, Blob>;
  /**
   * Ids the meta lists as rejected that STILL HAVE FILES.
   *
   * Two jobs in one list, both of which need exactly this set:
   * - **the prune** - it is what the next meta write stores, so an id
   *   whose files are gone drops out and the list stays bounded;
   * - **the sweep** - those are deletes that did not finish, and since
   *   `clear` lost its last caller nothing else would ever reclaim them.
   */
  rejectedIds: readonly string[];
  /**
   * EVERY id the meta on disk rejects, files or not.
   * `rejectedIds` is pruned, and the next meta write stores it - but until
   * that write lands the meta still rejects the pruned ids, so a change of
   * one must be claimed against THIS list, or the next read hides it.
   */
  rejectedOnDisk: readonly string[];
  /**
   * The AR visits' logs (M3b), oldest first: what the summary after Finish
   * needs from visits of an earlier page load. Not part of `draft`: a visit
   * is never written into the zip - but it is offered with the draft and
   * keeps it from counting as spent (`draftIsSpent`),
   * so only a discard drops it. A visit id the meta
   * rejects is skipped like an object's, and its file is among
   * `storedIds`, so a discard or a spent draft sweeps it with the rest.
   */
  visits: readonly VisitLogEntry[];
  /**
   * EVERY object id this read saw on disk, including the ones it refused
   * and the ones the meta rejects.
   *
   * `draft.objects` is what could be PARSED: a record written by an older
   * version, or a photo record whose bytes are missing, is skipped - and
   * both leave their files behind. `clear` used to sweep those, and with
   * its last caller gone nothing reclaims them, so they would survive for
   * the life of the origin in a namespace keyed by tour url. The
   * half-written photo is not hypothetical: `writeDraftObject` returns
   * false when the photo write hits a quota wall, and the record it
   * already wrote stays.
   *
   * Captured at READ time, exactly like `draft.objects`, so nothing this
   * session writes afterwards can be in the list.
   */
  storedIds: readonly string[];
  /** The files brought in here, with their bytes. */
  files: readonly BroughtFile[];
  /**
   * How many photo records (`photoBytesRequired`, the phone's rule) and
   * brought files the read dropped because their bytes did not read: part of
   * the draft that did not read, which the caller tells the creator.
   */
  bytesUnread: number;
  /**
   * The entries (`draftEntryOf`) with a file the store failed to read (none
   * for one that is missing or does not parse): each costs itself, but it
   * may hold work, so the draft is not known to be spent and what is named
   * here must not be written over as if it had been offered.
   */
  unread: readonly string[];
}

/**
 * Read the whole draft, skipping anything unreadable.
 *
 * Returns undefined when there is no meta file - a directory with objects
 * but no meta cannot say which tour it belongs to, and guessing is how a
 * draft ends up appended to the wrong zip.
 */
export async function readDraft(
  store: DraftFileStore,
  options: {
    /** Drop a photo record whose bytes are missing (the phone's rule,
     *  default). The desktop editor reads with it off:
     *  its photo notes' bytes are in the file it opened, never in the
     *  draft. */
    readonly photoBytesRequired?: boolean;
  } = {},
): Promise<StoredDraft | undefined> {
  const metaText = await store.getText(META_KEY);
  if (metaText === undefined) return undefined;
  let meta: DraftMeta;
  try {
    const parsed: unknown = JSON.parse(metaText);
    if (!isMeta(parsed)) return undefined;
    meta = parsed;
  } catch {
    return undefined;
  }
  // An unreadable LEVEL costs the measurement, not the walk. The meta's
  // fields say which tour a draft belongs to and how big the printed code
  // is - without them the draft cannot be used at all - but a level that
  // does not read is "this draft has no measurement yet", which is a shape
  // the whole flow already supports. Discarding the draft instead would
  // throw away every placement the creator made, which is the opposite of
  // the rule two screens up: a record that does not read costs itself and
  // nothing else. `readDraftCodes` reads each field so.
  const unread = new Set<string>();
  const failed = (id: string) => (): undefined => {
    unread.add(id);
    return undefined;
  };
  const codes =
    (await readDraftCodes(store).catch(failed(CODES_REJECTED))) ?? NO_CODES;

  const keys = await store.keys();
  // The committed rejections. Read from the raw parsed value, not through
  // the interface: `isMeta` does not validate this field, deliberately -
  // see `rejectedIdsOf`.
  const rejected = new Set(rejectedIdsOf(meta.rejected));
  const objects: TourObject[] = [];
  const photos = new Map<string, Blob>();
  let photosUnread = 0;
  // One snapshot, every prefix: a photo file whose record never landed has
  // no `object:` key at all, so listing only those would miss it.
  const entries = new Set(keys.flatMap((key) => draftEntryOf(key) ?? []));
  // The deletions (tombstones), unless rejected: a discarded draft's
  // deletions go with it.
  const deleted = keys.flatMap((key) =>
    key.startsWith(DELETED_PREFIX) &&
    !rejected.has(key.slice(DELETED_PREFIX.length))
      ? [key.slice(DELETED_PREFIX.length)]
      : [],
  );
  const tombstoned = new Set(deleted);
  for (const key of keys) {
    if (!key.startsWith(OBJECT_PREFIX)) continue;
    // A tombstone outranks a record a crash left behind it
    // (`writeDraftDeletion`).
    if (tombstoned.has(key.slice(OBJECT_PREFIX.length))) continue;
    // A committed rejection outranks the file. Skipping here also skips
    // the photo read below, so a rejected photo's bytes never reach the
    // finish either.
    if (rejected.has(key.slice(OBJECT_PREFIX.length))) continue;
    const didNotRead = failed(key.slice(OBJECT_PREFIX.length));
    const text = await store.getText(key).catch(didNotRead);
    if (text === undefined) continue;
    const object = parseDraftObject(text);
    // A corrupt record costs itself and nothing else - the reason each one
    // has its own file.
    if (object === null) continue;
    objects.push(object);
    // A captured photo's bytes are its picture's own file; a picture
    // naming an asset of the tour has none here.
    if (object.kind !== "picture" || object.image !== object.id) continue;
    // Copied into memory now: the store hands out a snapshot of the entry
    // (`handle.getFile()`), whose reads fail once the entry is written
    // again or removed - and a restore writes this very entry again. One
    // that does not read costs its record where bytes are required, as
    // absent ones do, but is not taken for them: the entry is named in
    // `unread`, so the caller neither removes it nor writes over it.
    const stored = await store.getBlob(photoKey(object.id)).catch(didNotRead);
    const bytes = await stored?.arrayBuffer().catch(didNotRead);
    const blob =
      stored === undefined || bytes === undefined
        ? undefined
        : new Blob([bytes], { type: stored.type });
    // A photo record whose bytes are gone would name a content entry the
    // rebuilt zip does not contain, which is a failure mode of its own. Drop the record with them - unless the caller's photos live
    // in the file it opened (the editor's).
    if (blob === undefined && options.photoBytesRequired === false) continue;
    if (blob === undefined) {
      objects.pop();
      photosUnread += 1;
      continue;
    }
    photos.set(object.id, blob);
  }
  // Stable order: the store lists in whatever order the directory yields,
  // and a tour's objects should not shuffle between restores.
  objects.sort(
    (a, b) =>
      (a.createdAtIso ?? "").localeCompare(b.createdAtIso ?? "") ||
      a.id.localeCompare(b.id),
  );
  // The bases (M6 E2p), unless rejected; none at all in an older draft.
  const bases = new Map<string, DraftBase>();
  for (const key of keys) {
    if (!key.startsWith(BASE_PREFIX)) continue;
    const id = key.slice(BASE_PREFIX.length);
    if (rejected.has(id)) continue;
    // One that cannot be read is no base: never superseded.
    const base = parseDraftBase(
      await store.getText(key).catch(() => undefined),
    );
    if (base !== undefined) bases.set(id, base);
  }
  const visits = await readVisits(store, keys, rejected, failed);
  const brought = await readFiles(store, keys, rejected, failed);
  return {
    draft: {
      tourUrl: meta.tourUrl,
      sizeM: meta.sizeM,
      level: codes.level,
      levels: codes.levels,
      objects,
      deleted: deleted.sort(),
      ...(bases.size === 0 ? {} : { bases }),
    },
    photos,
    rejectedIds: [...rejected].filter((id) => entries.has(id)),
    rejectedOnDisk: [...rejected],
    visits,
    storedIds: [...entries].filter(
      (id) => id !== SETTINGS_REJECTED && id !== CODES_REJECTED,
    ),
    files: brought.files,
    bytesUnread: photosUnread + brought.unread,
    unread: [...unread],
  };
}

/** The visits' logs among `keys`, minus rejected ids, oldest first. A
 *  corrupt visit file costs itself, like an object. */
async function readVisits(
  store: DraftFileStore,
  keys: readonly string[],
  rejected: ReadonlySet<string>,
  failed: (id: string) => () => undefined,
): Promise<VisitLogEntry[]> {
  const visits: VisitLogEntry[] = [];
  for (const key of keys) {
    if (!key.startsWith(VISIT_PREFIX)) continue;
    const id = key.slice(VISIT_PREFIX.length);
    if (rejected.has(id)) continue;
    const text = await store.getText(key).catch(failed(id));
    const entry = text === undefined ? null : parseVisitLogEntry(text);
    if (entry !== null) visits.push(entry);
  }
  return visits.sort(
    (a, b) => a.atMs - b.atMs || a.visitId.localeCompare(b.visitId),
  );
}

function isMeta(value: unknown): value is DraftMeta {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record["tourUrl"] === "string" &&
    typeof record["sizeM"] === "number" &&
    Number.isFinite(record["sizeM"])
  );
}

/**
 * The measured level, or null - checked field by field for the same reason
 * an object is.
 *
 * `typeof x === "object"` accepted `{}`, `[]` and `{ id: 5 }`, which were
 * then used as `{ id: string; json: string }`. This field travels further
 * than any other: it reaches `hostedLevelJson(level.id)`, then the
 * code in hand, then `qrLevelEntryName(minted.id)`, which throws on an
 * id that is not a safe string. The creator would get an opaque finish
 * failure and no way forward but to re-measure or discard the draft - the
 * failure this feature exists to prevent. A record this cannot read must
 * come back as "no draft", never as a level the finish cannot name.
 */
function isLevel(value: unknown): value is DraftLevel | null {
  if (value === null) return true;
  if (typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  // The framework's OWN id rule, not `typeof === "string"`: the throw this
  // guard exists to prevent is `qrLevelFileName`'s, and that rejects a
  // string carrying a path separator or a `..` segment. A weaker check here
  // reads as closed while the failure path stays open.
  return (
    isWritableQrLevelId(record["id"]) && typeof record["json"] === "string"
  );
}
