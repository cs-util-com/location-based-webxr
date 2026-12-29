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
 * WHY A SETTINGS RECORD PER FILE. The record holds the tour's settings whole,
 * and every file of a tour opens the same draft. An edit over an older copy
 * would replace the unsaved settings of a newer one, which the older copy cannot
 * even show. So a record names the file it was made over (`base`, that file's
 * newest save), and waits for it or for one that came after it. The pages read
 * and write `SETTINGS_KEY` alone: an open puts its file's record there and the
 * one it finds aside.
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
  isSettingsEntry,
  objectKey,
  readDraftCodes,
  readSettingsText,
  rejectedIdsOf,
  removeDraftEntry,
  SETTINGS_KEY,
  SETTINGS_REJECTED,
  storedMeta,
  writeDraftCodes,
  writeDraftMeta,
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
  return isSettingsEntry(id)
    ? id.slice(1)
    : [deletedKey(id), objectKey(id), fileKey(id)].find((k) =>
        keys.includes(k),
      );
}

/** A record's text read; undefined for one that does not parse. */
function recordOf(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** The record in `key`; undefined for none, or one that does not read. */
async function recordAt(store: DraftFileStore, key: string): Promise<unknown> {
  const text = await store.getText(key).catch(() => undefined);
  return recordOf(text ?? "null");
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

/** The texts of the settings records after an open: the one the page is asked
 *  about, and those that wait for another file. */
export interface SettingsTexts {
  readonly front: string;
  readonly waiting: string;
}

/** Whether a record in `texts` names `id`. */
export function namesId(texts: string, id: string): boolean {
  return texts.includes(JSON.stringify(id));
}

const asideKey = (base: unknown = ""): string =>
  `${SETTINGS_KEY}:${String(base)}`;

/**
 * The settings' part of an open: a record that one of `saves` has goes. Of the
 * others the newest made over this file, or over one it came from, comes in
 * front. One without a base is the oldest of all. The rest waits aside. Rejects
 * when a step does not land; then no record is lost, but the one in front may be
 * another file's.
 */
async function settingsInFront(
  store: DraftFileStore,
  keys: readonly string[],
  saves: Saves,
): Promise<SettingsTexts> {
  const found: { key: string; text: string; base: unknown }[] = [];
  // The front one first: a crash can leave its older self aside.
  for (const key of new Set([SETTINGS_KEY, ...keys])) {
    if (!isSettingsEntry(`:${key}`)) continue;
    const text = await readSettingsText(store, key);
    if (text === undefined) continue;
    const record = recordOf(text) as { base?: unknown } | null | undefined;
    if (isSavedIn(record, saves)) await store.remove(key);
    else found.push({ key, text, base: record?.base });
  }
  const front = found.find((r) => r.key === SETTINGS_KEY);
  let own: (typeof found)[number] | undefined;
  for (const base of [undefined, ...saves]) {
    own = found.find((r) => r.base === base) ?? own;
  }
  const landed = async (write: Promise<boolean>): Promise<void> => {
    if (!(await write)) throw new Error("a settings record was not moved");
  };
  if (own !== front) {
    if (front !== undefined)
      await landed(store.put(asideKey(front.base), front.text));
    await store.remove(SETTINGS_KEY);
    // What "Delete it" rejected is gone now; this one was never asked about.
    const meta = await storedMeta(store);
    const rejected = rejectedIdsOf(meta?.rejected);
    if (meta !== undefined && rejected.includes(SETTINGS_REJECTED)) {
      const left = rejected.filter((id) => id !== SETTINGS_REJECTED);
      await landed(writeDraftMeta(store, { ...meta, rejected: left }));
    }
    if (own !== undefined) await landed(store.put(SETTINGS_KEY, own.text));
  }
  const aside = own && asideKey(own.base);
  if (aside !== undefined && keys.includes(aside)) await store.remove(aside);
  const waiting = found.filter((r) => r.base !== own?.base);
  return {
    front: own?.text ?? "",
    waiting: waiting.map((r) => r.text).join("\n"),
  };
}

/**
 * An open of a file that names `saves`: every record one of them has goes, but
 * for an AR visit, which no file has, and a brought file that a settings record
 * still names. Then the settings record for this file is in front. Run before
 * the draft is read. A record that cannot be read stays, for that read to
 * report. Undefined when the settings records could not be put in order.
 */
export async function dropSaved(
  store: DraftFileStore,
  saves: Saves = [],
): Promise<SettingsTexts | undefined> {
  const keys = await store.keys();
  const settings = await settingsInFront(store, keys, saves).catch(
    () => undefined,
  );
  if (saves.length === 0) return settings;
  const kept = (id: string): boolean =>
    settings === undefined || namesId(settings.front + settings.waiting, id);
  for (const id of new Set(keys.flatMap((key) => draftRecordOf(key) ?? []))) {
    if (id === CODES_REJECTED || isSettingsEntry(id)) continue;
    const key = statingKey(id, keys);
    if (key === fileKey(id) && kept(id)) continue;
    if (key !== undefined && isSavedIn(await recordAt(store, key), saves)) {
      await removeDraftEntry(store, id);
    }
  }
  const codes = await readDraftCodes(store).catch(() => undefined);
  if (codes === undefined) return settings;
  const left = mapCodes(codes, (l) => (isSavedIn(l, saves) ? null : l));
  if (left.levels.length === codes.levels.length) return settings;
  if (left.levels.length > 0) await writeDraftCodes(store, left);
  else await store.remove(CODES_KEY);
  return settings;
}
