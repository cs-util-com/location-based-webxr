/**
 * The character library on this device: each character is a folder with
 * `frames.png` (the four poses), `bottom.png` (the lower row, where the sheet
 * had one), `action-1.png` to `action-8.png` (each of the drawings below it that
 * was taken, where it had 16), `image.png` (the author's picture) and
 * `character.json` (the record). The record is written last, so a folder
 * without one is a save under way or an interrupted one. Only one older
 * than `UNFINISHED_AGE_MS` (by the time in its id) counts as interrupted:
 * `list()` skips and counts it and the next `save()` removes it; a younger
 * one may be another tab's save in flight, so it is skipped and left. A
 * folder whose record does not read (damaged, or written by a newer
 * version) is skipped and counted too, but kept.
 *
 * The skeleton that a person corrected is no file of the folder: the page of
 * the skeletons keeps it (`kept-skeleton.ts`). It comes and goes with the
 * character here, written before the record and dropped after the folder.
 *
 * Storage is behind `LibraryStore`, so the rules here are tested in memory
 * and the page passes the device store (`opfs-library-store.ts`).
 */

import { pageStorage } from "../page-storage.js";
import {
  keepSkeleton,
  keptSkeleton,
  savedFigure,
  type SkeletonStorage,
} from "../theater/kept-skeleton.js";
import type { Skeleton } from "../theater/skeleton.js";

import {
  type ActionSizes,
  type BottomSizes,
  type CharacterRecord,
  ALWAYS_IN,
  CHARACTER_FORMAT,
  cappedName,
  DEFAULT_TOOL,
  nameProblem,
  libraryIdTime,
  newLibraryId,
  nextGuideName,
  recordOf,
  withDrawing,
} from "./character-record.js";

/** How old a folder without a record must be to count as an interrupted
 *  save. A save writes a few pictures of up to a few MB and a small record, under
 *  a second even on a slow phone; a tab the browser froze in the
 *  background mid-save may resume minutes later. Ten minutes covers both
 *  with room, and costs only that a real leftover waits that long. */
export const UNFINISHED_AGE_MS = 10 * 60_000;

export type LibraryFile =
  | "frames.png"
  | "bottom.png"
  | `action-${number}.png`
  | "image.png"
  | "character.json";

/** Back, step, raised and hurt: four cells side by side as in `frames.png`,
 *  that of a drawing that was left out empty. */
export interface CharacterBottom {
  readonly sizes: BottomSizes;
  readonly picture: Blob;
}

/** One of the eight drawings of a sheet of 16 below its lower row: a square
 *  picture of 512 pixels, and its size in it (`ActionSizes`). */
export interface CharacterAction {
  readonly size: number;
  readonly picture: Blob;
}

/** All eight in their order, `null` for one that was left out. */
export type CharacterActions = readonly (CharacterAction | null)[];

/** What a record says of them; nothing when none is there. */
export function actionSizes(actions: CharacterActions): {
  readonly actions?: ActionSizes;
} {
  const sizes = actions.map((one) => one?.size ?? null);
  return sizes.some((size) => size !== null) ? { actions: sizes } : {};
}

const actionFile = (i: number): LibraryFile => `action-${i + 1}.png`;

export interface LibraryStore {
  /** The ids of every folder, complete or not. */
  ids(): Promise<string[]>;
  read(id: string, file: LibraryFile): Promise<Blob | null>;
  write(id: string, file: LibraryFile, blob: Blob): Promise<void>;
  /** Removes the folder and everything in it; a missing one is fine. */
  remove(id: string): Promise<void>;
}

export interface SaveRequest {
  readonly name: string;
  readonly steady: boolean;
  readonly describedAs: string;
  readonly frames: Blob;
  readonly image: Blob;
  readonly bottom?: CharacterBottom;
  readonly actions?: CharacterActions;
  /** The one that a person corrected; without it the character is on the
   *  guess. */
  readonly skeleton?: Skeleton;
  readonly tool?: string;
  /** Drawings of `POSE_NAMES` whose pictures are saved, but which are left out
   *  until a person takes them in. */
  readonly leftOut?: readonly number[];
  /** The id of the character that this one is a new cut of. It takes over the
   *  name and the time of that one, which goes when this one is complete. */
  readonly replaces?: string;
}

/** The record of a character just saved. */
interface SavedRecord extends CharacterRecord {
  /** The one that it replaces could not be removed, and is still there. */
  readonly isOldThere?: true;
  /** The browser did not keep its skeleton: the character is saved, and on the
   *  guess. */
  readonly isSkeletonLost?: true;
}

interface LibraryListing {
  /** Complete entries, newest first. */
  readonly entries: CharacterRecord[];
  /** Folders without a readable record (unfinished or damaged). */
  readonly interrupted: number;
}

export interface CharacterFiles {
  readonly record: CharacterRecord;
  readonly frames: Blob;
  readonly image: Blob;
  readonly bottom?: CharacterBottom;
  /** As it is kept now; missing when the character is on the guess. */
  readonly skeleton?: Skeleton;
}

export interface CharacterLibrary {
  /** Rejects with the first error of a write, and then nothing of the try is
   *  left on the device. */
  save(req: SaveRequest): Promise<SavedRecord>;
  list(): Promise<LibraryListing>;
  rename(id: string, name: string): Promise<CharacterRecord>;
  /** Leaves drawing `index` of `POSE_NAMES` out, or takes it in again. Only the
   *  record changes. */
  leaveOut(id: string, index: number, isOut: boolean): Promise<CharacterRecord>;
  /** Its skeleton goes, too. When the folder cannot be removed both stay. */
  remove(id: string): Promise<void>;
  files(id: string): Promise<CharacterFiles>;
  /** One of the eight drawings below the lower row (0 strike to 7 defeated
   *  face down), read when it is asked for: `files` has none of them, as each
   *  that is drawn costs memory. `null` for one that is not there. */
  action(id: string, i: number): Promise<CharacterAction | null>;
  /** Drawing `index` of `POSE_NAMES` of those that a person left out: one of the
   *  lower row with the picture of the whole row. `null` for any other. */
  leftOut(id: string, index: number): Promise<CharacterAction | null>;
  /** Removes the interrupted saves now, as the next save would. */
  tidy(): Promise<void>;
}

export interface LibraryClock {
  now(): number;
  random(): number;
}

const GONE = "This character is no longer on this device.";

const jsonBlob = (rec: CharacterRecord): Blob =>
  new Blob([JSON.stringify(rec)], { type: "application/json" });

export function createCharacterLibrary(
  store: LibraryStore,
  clock: LibraryClock = { now: Date.now, random: Math.random },
  skeletons: SkeletonStorage | null = pageStorage(),
): CharacterLibrary {
  /** The folder and then the skeleton: a character that is still there never
   *  loses it. */
  async function discard(id: string): Promise<void> {
    await store.remove(id);
    keepSkeleton(savedFigure(id), null, skeletons);
  }

  /** Removes the one that a new cut replaces. True when it is still there. */
  const isLeftOver = async (id: string | undefined): Promise<boolean> =>
    id !== undefined &&
    discard(id).then(
      () => false,
      () => true,
    );

  /** All files of a new character, the record last, which it gives back. True
   *  when it has all that was asked for, false when its skeleton was not kept. */
  async function writeAll(
    rec: CharacterRecord,
    { frames, bottom, actions = [], image, skeleton, replaces }: SaveRequest,
  ): Promise<[CharacterRecord, isWhole: boolean]> {
    const { libraryId: id } = rec;
    await store.write(id, "frames.png", frames);
    if (bottom) await store.write(id, "bottom.png", bottom.picture);
    for (const [i, one] of actions.entries()) {
      if (one) await store.write(id, actionFile(i), one.picture);
    }
    await store.write(id, "image.png", image);
    const isWhole =
      skeleton === undefined ||
      keepSkeleton(savedFigure(id), skeleton, skeletons);
    // Read only now: the old one may have got its name while the pictures were
    // written. One that was removed meanwhile has no new cut.
    const old = replaces === undefined ? {} : await takenOver(replaces);
    const whole = { ...rec, ...old };
    await store.write(id, "character.json", jsonBlob(whole));
    return [whole, isWhole];
  }

  /** What a new cut has of the character that it replaces. */
  async function takenOver(id: string) {
    const { name, autoName, createdAtIso, describedAs } = await existing(id);
    return { name, autoName, createdAtIso, describedAs };
  }

  async function readRecord(id: string): Promise<CharacterRecord | null> {
    const blob = await store.read(id, "character.json");
    if (!blob) return null;
    try {
      const rec = recordOf(JSON.parse(await blob.text()));
      return rec && rec.libraryId === id ? rec : null;
    } catch {
      return null;
    }
  }

  /** The folders without a record old enough to be interrupted saves (an
   *  id that holds no time is one too). */
  const stale = (ids: readonly string[], now: number): string[] =>
    ids.filter((id) => {
      const t = libraryIdTime(id);
      return t === null || now - t >= UNFINISHED_AGE_MS;
    });

  async function scan(): Promise<{
    entries: CharacterRecord[];
    unreadable: number;
    unfinished: string[];
  }> {
    const entries: CharacterRecord[] = [];
    const unfinished: string[] = [];
    let unreadable = 0;
    for (const id of await store.ids()) {
      const rec = await readRecord(id);
      if (rec) entries.push(rec);
      else if (await store.read(id, "character.json")) unreadable++;
      else unfinished.push(id);
    }
    entries.sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
    return { entries, unreadable, unfinished };
  }

  async function existing(id: string): Promise<CharacterRecord> {
    const rec = await readRecord(id);
    if (!rec) throw new Error(GONE);
    return rec;
  }

  /** One change of a record after the other: each reads what the one before it
   *  wrote. */
  let changes: Promise<unknown> = Promise.resolve();
  function change(
    id: string,
    how: (rec: CharacterRecord) => CharacterRecord,
  ): Promise<CharacterRecord> {
    const own = changes.then(async () => {
      const rec = await existing(id);
      const next = how(rec);
      if (next !== rec) {
        await store.write(id, "character.json", jsonBlob(next));
      }
      return next;
    });
    changes = own.catch(() => {});
    return own;
  }

  return {
    async save(req) {
      const now = clock.now();
      const { entries, unfinished } = await scan();
      for (const id of stale(unfinished, now)) await discard(id);
      const given = cappedName(req.name);
      const { replaces, leftOut = [] } = req;
      const rec = leftOut.reduce<CharacterRecord>(
        (all, index) => withDrawing(all, index, true),
        {
          format: CHARACTER_FORMAT,
          libraryId: newLibraryId(now, () => clock.random()),
          name: given || nextGuideName(entries.map((e) => e.name)),
          autoName: given === "",
          createdAtIso: new Date(now).toISOString(),
          steady: req.steady,
          describedAs: req.describedAs,
          tool: req.tool ?? DEFAULT_TOOL,
          ...(req.bottom && { bottomRow: req.bottom.sizes }),
          ...(req.actions && actionSizes(req.actions)),
        },
      );
      try {
        const [done, isWhole] = await writeAll(rec, req);
        const saved = isWhole
          ? done
          : { ...done, isSkeletonLost: true as const };
        const isOldThere = await isLeftOver(replaces);
        return isOldThere ? { ...saved, isOldThere } : saved;
      } catch (e) {
        // A full device needs the room back now. What cannot be removed waits
        // for the next tidying.
        await discard(rec.libraryId).catch(() => {});
        throw e;
      }
    },

    async list() {
      const now = clock.now();
      const { entries, unreadable, unfinished } = await scan();
      return {
        entries,
        interrupted: unreadable + stale(unfinished, now).length,
      };
    },

    async rename(id, name) {
      const problem = nameProblem(name);
      if (problem) throw new Error(problem);
      return change(id, (rec) => ({
        ...rec,
        name: cappedName(name),
        autoName: false,
      }));
    },

    leaveOut: (id, index, isOut) =>
      change(id, (rec) => withDrawing(rec, index, isOut)),

    remove: discard,

    async tidy() {
      const now = clock.now();
      for (const id of stale((await scan()).unfinished, now)) {
        await discard(id);
      }
    },

    async files(id) {
      const record = await existing(id);
      const frames = await store.read(id, "frames.png");
      const image = await store.read(id, "image.png");
      if (!frames || !image) throw new Error(GONE);
      const { bottomRow: sizes } = record;
      const picture = sizes && (await store.read(id, "bottom.png"));
      const bottom = sizes && picture ? { sizes, picture } : undefined;
      const skeleton = keptSkeleton(savedFigure(id), skeletons);
      return {
        ...{ record, frames, image },
        ...(bottom && { bottom }),
        ...(skeleton && { skeleton }),
      };
    },

    async action(id, i) {
      const size = (await existing(id)).actions?.[i] ?? null;
      const picture = size && (await store.read(id, actionFile(i)));
      return size && picture ? { size, picture } : null;
    },

    async leftOut(id, index) {
      const i = index - ALWAYS_IN;
      const size = (await existing(id)).leftOut?.[i] ?? null;
      const file = i < 4 ? "bottom.png" : actionFile(i - 4);
      const picture = size && (await store.read(id, file));
      return size && picture ? { size, picture } : null;
    },
  };
}
