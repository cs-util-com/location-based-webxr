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
import { LOG_FILE, openScene, SCENE_FILE, type OpenScene } from "./open-scene";
import type { SceneFiles } from "./scene-files";
import { watchWrites } from "./scene-writes";
import { errorFields, type TheaterLog } from "./theater-log";

interface TheaterStoreOptions {
  readonly files: SceneFiles;
  readonly locks: Pick<LockManager, "request"> | undefined;
  readonly log: Pick<TheaterLog, "add" | "continueFrom">;
  /** Asks the browser not to clear the storage; called at the first take. */
  readonly persist: () => Promise<boolean>;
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
}

export interface TheaterStore {
  /** The scene that was made last, or a new one where there is none. `busy`:
   *  another tab has it. */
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
    persist().then(
      (persisted) =>
        log.add("storage", { usedBytes: null, quotaBytes: null, persisted }),
      (e: unknown) => log.add("error", errorFields("persist", e)),
    );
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
      const aside = `scene-refused-${newName([])}.json`;
      await writes.write(`${sceneId}/${aside}`, file);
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

  /** `opening` with the scene held against other tabs. */
  async function held(
    sceneId: string,
    opening: () => Promise<OpenScene>,
  ): Promise<HeldScene | "busy"> {
    const hold = await holdLock(locks, sceneId, {
      prefix: LOCKS,
      withoutLocks: "refuse",
    });
    if (hold.unanswered) {
      throw new Error(
        "This browser cannot tell whether the scene is open in another tab.",
      );
    }
    if (!hold.granted) return "busy";
    const letGo = async (): Promise<void> => {
      hold.release();
      await hold.released;
    };
    try {
      const opened = await opening();
      return {
        ...opened,
        async close() {
          await opened.flush();
          await letGo();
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
      const last = (await sceneIds()).at(-1);
      return last === undefined ? openNew() : held(last, () => read(last));
    },
    openNew,
  };
}
