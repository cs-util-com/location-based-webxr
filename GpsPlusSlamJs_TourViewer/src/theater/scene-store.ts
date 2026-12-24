/**
 * The recorded scenes of this device, a folder each, and which of them is
 * opened. A scene is open in one tab at a time.
 *
 * Sidecar: `scene-store.ts.md`.
 */

import { holdLock } from "gps-plus-slam-app-framework/storage/save-target";
import {
  NEW_SCENE,
  parseTheaterScene,
  type TheaterScene,
} from "../theater-document";
import {
  DELETED_FILE,
  LOG_FILE,
  openScene,
  refusedFile,
  SCENE_FILE,
  type OpenScene,
} from "./open-scene";
import type { SceneFiles } from "./scene-files";
import { watchWrites } from "./scene-writes";
import { errorFields, type TheaterLog } from "./theater-log";

interface TheaterStoreOptions {
  readonly files: SceneFiles;
  readonly locks: Pick<LockManager, "request"> | undefined;
  readonly log: Pick<TheaterLog, "add" | "continueFrom">;
  /** Asks the browser not to clear the storage; called at the first take. */
  readonly persist: () => Promise<boolean>;
  /** Its answer. `false`, also when it gave none: the browser may clear the
   *  recordings when it needs the room. */
  readonly onPersisted: (isKept: boolean) => void;
  /** The first write that fails, to be shown at once; `null` when nothing
   *  that failed is missing any more. */
  readonly onTrouble: (trouble: Error | null) => void;
  readonly now?: () => number;
  readonly random?: () => number;
}

export interface HeldScene extends OpenScene {
  /** Lets another tab have the scene. Rejects, and keeps it, while something
   *  of it is not on the disk. */
  close(): Promise<void>;
  /** Deletes the scene with everything in it. Rejects when it could not
   *  begin: the scene is as it was then. Once begun it is not opened any
   *  more; `false`: some of its files are still on the disk, and go when a
   *  scene is opened the next time. */
  remove(): Promise<boolean>;
}

export interface TheaterStore {
  /** The scene that was made last, or a new one where there is none. `busy`:
   *  another tab has it. Finishes the deletion of any that was deleted. */
  openLast(): Promise<HeldScene | "busy">;
  /** An empty scene beside the others. */
  openNew(): Promise<HeldScene | "busy">;
}

const LOCKS = "theater/";

/** A folder's name says when it was made; later ones sort after earlier. */
const NAME = /^[0-9a-z]{9}-[0-9a-z]{4}$/;
const TIME_DIGITS = 9;
const TAIL_DIGITS = 4;

const inDigits = (n: number, length: number): string =>
  Math.floor(n).toString(36).padStart(length, "0");

/** A new name after all of `names`, also when the clock was set back. */
function nameAfter(
  names: Iterable<string>,
  now: number,
  random: number,
): string {
  const times = [...names]
    .filter((name) => NAME.test(name))
    .map((name) => parseInt(name.slice(0, TIME_DIGITS), 36));
  const time = Math.max(now, ...times.map((t) => t + 1));
  const tail = random * 36 ** TAIL_DIGITS;
  return `${inDigits(time, TIME_DIGITS)}-${inDigits(tail, TAIL_DIGITS)}`;
}

export function createTheaterStore({
  files,
  locks,
  log,
  persist,
  onPersisted,
  onTrouble,
  now = Date.now,
  random = Math.random,
}: TheaterStoreOptions): TheaterStore {
  const writes = watchWrites(files, log, onTrouble);
  const newName = (names: Iterable<string>): string =>
    nameAfter(names, now(), random());
  let hasAsked = false;

  function askToPersist(): void {
    if (hasAsked) return;
    hasAsked = true;
    // A browser that lacks it throws at once: no reason not to record.
    void Promise.resolve()
      .then(persist)
      .catch((e: unknown) => {
        log.add("error", errorFields("persist", e));
        return false;
      })
      .then((persisted) => {
        log.add("storage", { usedBytes: null, quotaBytes: null, persisted });
        onPersisted(persisted);
      });
  }

  /** A copy of a file that holds no scene, whole or not at all. */
  async function putAside(sceneId: string, file: Blob): Promise<string> {
    const aside = refusedFile(newName([]));
    const path = `${sceneId}/${aside}`;
    try {
      await writes.write(path, file);
    } catch (e) {
      writes.forget(path);
      await files.remove(path).catch(() => undefined);
      throw e;
    }
    return aside;
  }

  const sceneIds = async (): Promise<string[]> =>
    (await files.list("")).folders.filter((name) => NAME.test(name)).sort();

  /** The scene in the file, or a new one. A file that holds no scene is put
   *  aside, never written over. Rejects when the disk does not give it. */
  async function readScene(sceneId: string): Promise<TheaterScene> {
    const path = `${sceneId}/${SCENE_FILE}`;
    const file = await files.read(path);
    // An empty one was made and never written.
    if (file === null || file.size === 0) return NEW_SCENE;
    const text = await file.text();
    try {
      return parseTheaterScene(JSON.parse(text));
    } catch (e) {
      const aside = await putAside(sceneId, file);
      await files.remove(path);
      const reason = e instanceof Error ? e.message : String(e);
      log.add("scene put aside", { file: aside, reason });
      return NEW_SCENE;
    }
  }

  async function read(sceneId: string): Promise<OpenScene> {
    const scene = await readScene(sceneId);
    const earlier = await files.read(`${sceneId}/${LOG_FILE}`);
    log.continueFrom((await earlier?.text()) ?? null);
    return openScene(sceneId, scene, {
      files,
      writes,
      log,
      nameAfter: newName,
      onTake: askToPersist,
    });
  }

  /** The scene against other tabs. */
  const hold = (sceneId: string): ReturnType<typeof holdLock> =>
    holdLock(locks, sceneId, { prefix: LOCKS, withoutLocks: "refuse" });

  const isDeleted = async (sceneId: string): Promise<boolean> =>
    (await files.list(sceneId)).files.includes(DELETED_FILE);

  const markOf = (sceneId: string): string => `${sceneId}/${DELETED_FILE}`;

  /** From here on the scene counts as deleted. Rejects when it surely does
   *  not: a mark nobody can look at or take away may be there, and what is
   *  recorded in a marked scene would be deleted with it. */
  async function markDeleted(sceneId: string): Promise<void> {
    const mark = markOf(sceneId);
    try {
      await files.write(mark, "");
    } catch (e) {
      // A file that was made and not written says as much.
      const isMarked = await isDeleted(sceneId).catch(() => null);
      const isGone =
        isMarked === null
          ? await files.remove(mark).then(
              () => true,
              () => false,
            )
          : !isMarked;
      if (isGone) throw e;
    }
  }

  /** Deletes what a marked scene still has, as far as the disk lets it, the
   *  mark last. Whether all of it is gone. */
  async function clear(sceneId: string): Promise<boolean> {
    let isAllGone = true;
    const attempt = async (step: () => Promise<void>): Promise<void> => {
      try {
        await step();
      } catch (e) {
        isAllGone = false;
        log.add("error", errorFields("delete the scene", e));
      }
    };
    await attempt(async () => {
      const { folders, files: names } = await files.list(sceneId);
      // Without it the next page would open what is left.
      if (!names.includes(DELETED_FILE)) await files.write(markOf(sceneId), "");
      for (const name of [...folders, ...names]) {
        if (name === DELETED_FILE) continue;
        await attempt(() => files.remove(`${sceneId}/${name}`));
      }
    });
    if (isAllGone) await attempt(() => files.remove(sceneId));
    return isAllGone;
  }

  /** The same for one that nobody has open. */
  async function finish(sceneId: string): Promise<void> {
    const lock = await hold(sceneId);
    if (lock.granted) await clear(sceneId);
    lock.release();
    await lock.released;
  }

  /** `opening` with the scene held against other tabs. */
  async function held(
    sceneId: string,
    opening: () => Promise<OpenScene>,
  ): Promise<HeldScene | "busy"> {
    const lock = await hold(sceneId);
    if (lock.unanswered) {
      throw new Error(
        "This browser cannot tell whether the scene is open in another tab.",
      );
    }
    if (!lock.granted) return "busy";
    const letGo = async (): Promise<void> => {
      lock.release();
      await lock.released;
    };
    try {
      const opened = await opening();
      return {
        ...opened,
        async close() {
          await opened.flush();
          await letGo();
        },
        async remove() {
          await markDeleted(sceneId);
          await opened.over();
          const isAllGone = await clear(sceneId);
          await letGo();
          return isAllGone;
        },
      };
    } catch (e) {
      await letGo();
      throw e;
    }
  }

  /** Written at once: the last scene is the one a page opens next time. One
   *  that cannot be written must not stand in front of the others then. */
  async function make(sceneId: string): Promise<OpenScene> {
    try {
      const text = JSON.stringify(NEW_SCENE);
      await writes.write(`${sceneId}/${SCENE_FILE}`, text);
    } catch (e) {
      writes.forget(sceneId);
      await files.remove(sceneId).catch(() => undefined);
      throw e;
    }
    return read(sceneId);
  }

  async function openNew(): Promise<HeldScene | "busy"> {
    const sceneId = newName(await sceneIds());
    return held(sceneId, () => make(sceneId));
  }

  return {
    async openLast() {
      let last: string | undefined;
      for (const sceneId of (await sceneIds()).reverse()) {
        // One that cannot be looked at is not passed over for an older one.
        // Behind the last it only waits for another time.
        const isGone = isDeleted(sceneId);
        const isMarked = await (last === undefined
          ? isGone
          : isGone.catch(() => false));
        if (isMarked) await finish(sceneId);
        else last ??= sceneId;
      }
      return last === undefined ? openNew() : held(last, () => read(last));
    },
    openNew,
  };
}
