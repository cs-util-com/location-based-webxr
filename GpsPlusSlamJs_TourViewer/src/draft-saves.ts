/**
 * Which save has a draft's record: the mark, and what an open does with it.
 *
 * WHY A MARK. A page cannot tell from a file's content whether it came before
 * or after a save. So every tour file names the saves that led to it
 * (`TourManifest.saves`), and a save that was handed over marks the records its
 * file carries with its own id. A file that names the save holds that work, or
 * was changed after it: the record goes. Any other file is from before the
 * save, or of another branch: the record is offered like unsaved work.
 *
 * The mark is a field of the record's own JSON, so the next write of the item
 * replaces the two together, in one step on the disk.
 *
 * @see draft-saves.ts.md
 */

import type { TourManifest } from "gps-plus-slam-app-framework/ar/tour-manifest";
import type { DraftFileStore } from "gps-plus-slam-app-framework/storage";
import { isRecord } from "gps-plus-slam-app-framework/utils/json-guards";
import {
  CODES_KEY,
  CODES_REJECTED,
  deletedKey,
  draftRecordOf,
  fileKey,
  objectKey,
  readDraftCodes,
  removeDraftEntry,
  SETTINGS_KEY,
  SETTINGS_REJECTED,
  writeDraftCodes,
  type DraftCodes,
} from "./draft-persistence.js";

/** A record's mark: the id of the save whose file has it. */
export interface SaveMark {
  readonly savedIn?: string;
}

/** The saves a file names, oldest first. */
type Saves = NonNullable<TourManifest["saves"]>;

/** Whether one of `saves` has `record`. */
export function isSavedIn(record: unknown, saves: Saves): boolean {
  const mark = isRecord(record) ? record["savedIn"] : undefined;
  return typeof mark === "string" && saves.includes(mark);
}

/** `record` with the mark of the newest of `saves`; as it is when one of them
 *  has it already, or there is none. */
export function markedIn<T extends object>(
  record: T,
  saves: Saves,
): T & SaveMark {
  const savedIn = saves.at(-1);
  return savedIn === undefined || isSavedIn(record, saves)
    ? record
    : { ...record, savedIn };
}

/** The file that states what the draft holds for `id`: a tombstone outranks a
 *  record a crash left behind it. */
function statingKey(id: string, keys: readonly string[]): string | undefined {
  return id === SETTINGS_REJECTED
    ? SETTINGS_KEY
    : [deletedKey(id), objectKey(id), fileKey(id)].find((k) =>
        keys.includes(k),
      );
}

/** The record in `key`; undefined for none, or one that does not read. */
async function recordAt(store: DraftFileStore, key: string): Promise<unknown> {
  try {
    return JSON.parse((await store.getText(key)) ?? "null") as unknown;
  } catch {
    return undefined;
  }
}

/** Mark the record of entry `id`, which the file of `saves` carries. One that
 *  does not land leaves the record unmarked: offered too often, never lost. */
export async function markDraftEntry(
  store: DraftFileStore,
  id: string,
  saves: Saves,
): Promise<void> {
  const key = statingKey(id, await store.keys());
  if (key === undefined) return;
  const record = await recordAt(store, key);
  if (record === undefined) return;
  // A tombstone holds no more than its mark.
  const was = isRecord(record) ? record : {};
  const marked = markedIn(was, saves);
  if (marked !== was) await store.put(key, JSON.stringify(marked));
}

/** Whether the draft keeps the brought file `id` as work no save has. */
export async function holdsUnsavedFile(
  store: DraftFileStore,
  id: string,
): Promise<boolean> {
  const record = await recordAt(store, fileKey(id));
  return isRecord(record) && record["savedIn"] === undefined;
}

/** `codes` with `change` made to each; one that gives null goes. */
export function mapCodes(
  { level, levels }: DraftCodes,
  change: (code: DraftCodes["levels"][number]) => typeof level,
): DraftCodes {
  return {
    level: level === null ? null : change(level),
    levels: levels.flatMap((l) => change(l) ?? []),
  };
}

/**
 * An open of a file that names `saves`: every record one of them has goes, but
 * for an AR visit, which no file has. Run before the draft is read. A record
 * that cannot be read stays, for that read to report.
 */
export async function dropSaved(
  store: DraftFileStore,
  saves: Saves = [],
): Promise<void> {
  if (saves.length === 0) return;
  const keys = await store.keys();
  for (const id of new Set(keys.flatMap((key) => draftRecordOf(key) ?? []))) {
    if (id === CODES_REJECTED) continue;
    const key = statingKey(id, keys);
    if (key === undefined) continue;
    const record = await recordAt(store, key);
    if (!isSavedIn(record, saves)) continue;
    // What the saved file could not show is not in it (`settingsText`).
    const waits = isRecord(record) ? record["waits"] : undefined;
    if (waits === undefined) await removeDraftEntry(store, id);
    else await store.put(key, JSON.stringify({ waits }));
  }
  const codes = await readDraftCodes(store).catch(() => undefined);
  if (codes === undefined) return;
  const left = mapCodes(codes, (l) => (isSavedIn(l, saves) ? null : l));
  if (left.levels.length === codes.levels.length) return;
  if (left.levels.length > 0) await writeDraftCodes(store, left);
  else await store.remove(CODES_KEY);
}
