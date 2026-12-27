/**
 * How a scene of this phone is deleted: held against other tabs, marked so
 * that no page opens what is left of it, then emptied. One that this page
 * cannot open is deleted here without opening it.
 *
 * Sidecar: `scene-removal.ts.md`.
 */

import { holdLock } from "gps-plus-slam-app-framework/storage/save-target";
import { OtherVersion } from "./play-file";
import type { SceneFiles } from "./scene-files";
import { DELETED_FILE, markIn, playInFolder } from "./scene-folder";
import { errorFields, type TheaterLog } from "./theater-log";

/** Without `query` nobody knows which scenes another tab has. */
export type SceneLocks = Pick<LockManager, "request"> &
  Partial<Pick<LockManager, "query">>;

/** Without an answer to who has a scene open no scene is touched. The message
 *  can be shown. */
export class NoLocks extends Error {}

/** What became of a scene that was to be deleted. `left`: it is not opened
 *  any more; some of its files are still on the disk, and go when a scene is
 *  opened the next time. `unsure`: the disk did not say whether it counts as
 *  deleted. None of its files are gone, and it may be opened again. */
export type Removal = "gone" | "left" | "unsure";

/** The name of the lock of a scene begins with this. */
export const LOCKS = "theater/";

interface RemovalOptions {
  readonly files: SceneFiles;
  readonly locks: SceneLocks | undefined;
  readonly log: Pick<TheaterLog, "add">;
}

export interface SceneRemoval {
  readonly hold: (sceneId: string) => ReturnType<typeof holdLock>;
  readonly isMarked: (sceneId: string) => Promise<boolean>;
  readonly markDeleted: (sceneId: string) => Promise<boolean>;
  readonly clear: (sceneId: string) => Promise<Removal>;
  /** Deletes a scene that another version of this page made, with everything
   *  in it. `busy`: another tab has it. `other`: it is none of these any more,
   *  and nothing was deleted. Rejects when it could not begin: the scene is as
   *  it was then. */
  readonly removeForeign: (
    sceneId: string,
  ) => Promise<Removal | "busy" | "other">;
}

export function createSceneRemoval({
  files,
  locks,
  log,
}: RemovalOptions): SceneRemoval {
  /** Whether the folder is a scene that was deleted or that is not whole. */
  const isMarked = async (sceneId: string): Promise<boolean> =>
    markIn((await files.list(sceneId)).files) !== undefined;

  /** The scene against other tabs. */
  const hold = (sceneId: string): ReturnType<typeof holdLock> =>
    holdLock(locks, sceneId, { prefix: LOCKS, withoutLocks: "refuse" });

  const markOf = (sceneId: string): string => `${sceneId}/${DELETED_FILE}`;

  /** From here on the scene counts as deleted. Rejects when it surely does
   *  not. `false` when that is not known: a mark nobody can look at or take
   *  away may be there, and what is recorded in a marked scene would be
   *  deleted with it. */
  async function markDeleted(sceneId: string): Promise<boolean> {
    const mark = markOf(sceneId);
    try {
      await files.write(mark, "");
      return true;
    } catch (e) {
      // A file that was made and not written says as much.
      const isThere = await isMarked(sceneId).catch(() => null);
      const isGone =
        isThere === null
          ? await files.remove(mark).then(
              () => true,
              () => false,
            )
          : !isThere;
      if (isGone) throw e;
      return isThere === true;
    }
  }

  /** Deletes what a marked scene still has, as far as the disk lets it, the
   *  mark last. One without a mark gets it before anything goes, or the next
   *  page would open what is left. */
  async function clear(sceneId: string): Promise<Removal> {
    let result = "unsure" as Removal;
    const attempt = async (step: () => Promise<void>): Promise<void> => {
      try {
        await step();
      } catch (e) {
        if (result === "gone") result = "left";
        log.add("error", errorFields("delete the scene", e));
      }
    };
    await attempt(async () => {
      const { folders, files: names } = await files.list(sceneId);
      const mark = markIn(names);
      const isBegun = folders.length + names.length > 0;
      if (mark === undefined && isBegun) {
        await files.write(markOf(sceneId), "");
      }
      result = "gone";
      for (const name of [...folders, ...names]) {
        if (name === mark) continue;
        await attempt(() => files.remove(`${sceneId}/${name}`));
      }
    });
    if (result === "gone") await attempt(() => files.remove(sceneId));
    return result;
  }

  /** Looked at anew: the list may be old. */
  async function isForeign(sceneId: string): Promise<boolean> {
    try {
      await playInFolder(files, sceneId, () => undefined);
      return false;
    } catch (e) {
      if (e instanceof OtherVersion) return true;
      throw e;
    }
  }

  async function removeForeign(
    sceneId: string,
  ): Promise<Removal | "busy" | "other"> {
    const lock = await hold(sceneId);
    if (lock.unanswered) {
      throw new NoLocks(
        "This browser cannot tell whether the scene is open in another tab.",
      );
    }
    if (!lock.granted) return "busy";
    try {
      if (!(await isForeign(sceneId))) return "other";
      const isMarkWritten = await markDeleted(sceneId);
      const result = await clear(sceneId);
      return isMarkWritten && result === "unsure" ? "left" : result;
    } finally {
      lock.release();
      await lock.released;
    }
  }

  return { hold, isMarked, markDeleted, clear, removeForeign };
}
