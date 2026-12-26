/**
 * The recorded scenes of this device, a folder each: which of them is opened,
 * how the page goes over to another one, and the list of them. A scene is
 * open in one tab at a time.
 *
 * Sidecar: `scene-store.ts.md`.
 */

import { holdLock } from "gps-plus-slam-app-framework/storage/save-target";
import { NEW_SCENE } from "../theater-document";
import {
  LOG_FILE,
  openScene,
  REFUSED_FILE,
  refusedFile,
  type OpenScene,
} from "./open-scene";
import { NewerPlay, playText } from "./play-file";
import type { SceneFiles } from "./scene-files";
import {
  DELETED_FILE,
  IMPORTING_FILE,
  isSceneId,
  markIn,
  nameAfter,
  PLAY_FILE,
  playInFolder,
} from "./scene-folder";
import { importScene, type ImportOutcome } from "./scene-import";
import {
  contentOf,
  listed,
  type ListedScene,
  type WhereOpen,
} from "./scene-list";
import { settleOldFile } from "./scene-takeover";
import { watchWrites } from "./scene-writes";
import { errorFields, type TheaterLog } from "./theater-log";

/** Without `query` nobody knows which scenes another tab has. */
export type SceneLocks = Pick<LockManager, "request"> &
  Partial<Pick<LockManager, "query">>;

interface TheaterStoreOptions {
  readonly files: SceneFiles;
  readonly locks: SceneLocks | undefined;
  readonly log: Pick<TheaterLog, "add" | "count" | "continueFrom">;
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

/** Without an answer to who has a scene open no scene is touched. The message
 *  can be shown. */
export class NoLocks extends Error {}

export interface HeldScene extends OpenScene {
  /** Lets another tab have the scene; this page writes nothing of it any
   *  more. One in which there is nothing is deleted. Rejects, and keeps it,
   *  while something of it is not on the disk. */
  leave(): Promise<void>;
  /** Deletes the scene with everything in it. Rejects when it could not
   *  begin: the scene is as it was then. After anything else this one takes
   *  nothing more. */
  remove(): Promise<Removal>;
}

/** What became of a scene that was to be deleted. `left`: it is not opened
 *  any more; some of its files are still on the disk, and go when a scene is
 *  opened the next time. `unsure`: the disk did not say whether it counts as
 *  deleted. None of its files are gone, and it may be opened again. */
type Removal = "gone" | "left" | "unsure";

/** A scene is opened in place of `from`, the one this page has: all of that
 *  one is on the disk and it is let go of before the answer. When anything
 *  goes wrong, and when the answer is a word, the page still has `from`. */
export interface TheaterStore {
  /** The scene that was used last, or else the one made last, or a new one
   *  where there is none. `busy`: another tab has it. Finishes the deletion of
   *  any that was deleted. One that a newer page made is passed over: this one
   *  cannot open it, and must not change it. */
  openLast(): Promise<HeldScene | "busy">;
  /** An empty scene beside the others. `from` itself when nothing is in it. */
  openNew(from?: HeldScene | null): Promise<HeldScene | "busy">;
  /** That scene. `gone`: there is none, or it was deleted. Rejects with a
   *  `NewerPlay` for one that a newer page made. */
  open(
    sceneId: string,
    from?: HeldScene | null,
  ): Promise<HeldScene | "busy" | "gone">;
  /** Every scene in which there is something, the newest first. Opens no
   *  voice and changes nothing. */
  list(): Promise<ListedScene[]>;
  /** Makes a new scene out of a file that was exported, and opens none. It is
   *  there as a whole or not at all: also when `signal` calls it off, which it
   *  can until the last moment. */
  importFile(file: Blob, signal?: AbortSignal): Promise<ImportOutcome>;
}

const LOCKS = "theater/";
/** Holds the name of the scene that was opened last. */
const LAST_USED_FILE = "last-used";

/** A scene that was read, and the log file it had. */
interface ReadScene {
  readonly opened: OpenScene;
  readonly earlierLog: string | null;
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
  /** The scenes this page has. */
  const mine = new Set<string>();
  /** The one the log is about. */
  let loggedId: string | null = null;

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

  /** The copy of a file with this text that was put aside before. */
  async function asideAlready(
    sceneId: string,
    text: string,
  ): Promise<string | undefined> {
    for (const name of (await files.list(sceneId)).files) {
      if (!REFUSED_FILE.test(name)) continue;
      const file = await files.read(`${sceneId}/${name}`);
      if ((await file?.text()) === text) return name;
    }
    return undefined;
  }

  /** A copy of a file that holds no scene, whole or not at all. The page may
   *  have ended right after an earlier one: there is no second one then. */
  async function putAside(sceneId: string, file: Blob): Promise<string> {
    const known = await asideAlready(sceneId, await file.text());
    if (known !== undefined) return known;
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
    (await files.list("")).folders.filter(isSceneId).sort();

  /** Whether the folder is a scene that was deleted or that is not whole. */
  const isMarked = async (sceneId: string): Promise<boolean> =>
    markIn((await files.list(sceneId)).files) !== undefined;

  /** The scene that was opened last, as far as anybody knows. */
  async function lastUsed(): Promise<string | null> {
    try {
      const sceneId = (await (await files.read(LAST_USED_FILE))?.text()) ?? "";
      return isSceneId(sceneId) ? sceneId : null;
    } catch (e) {
      log.add("error", errorFields("read which scene was last", e));
      return null;
    }
  }

  /** All folders of scenes: the one used last, then from the newest on. */
  async function inTurn(): Promise<string[]> {
    const ids = (await sceneIds()).reverse();
    const used = await lastUsed();
    const isFirst = (sceneId: string): number => (sceneId === used ? 0 : 1);
    return ids.sort((a, b) => isFirst(a) - isFirst(b));
  }

  /** The one that the next page opens. */
  async function nextOpened(): Promise<string | null> {
    for (const sceneId of await inTurn()) {
      if (!(await isMarked(sceneId))) return sceneId;
    }
    return null;
  }

  /** The next page opens this one. No reason not to use it when the disk does
   *  not take that. */
  async function remember({ sceneId }: OpenScene): Promise<void> {
    try {
      if ((await nextOpened()) === sceneId) return;
      await files.write(LAST_USED_FILE, sceneId);
    } catch (e) {
      log.add("error", errorFields("write which scene was last", e));
    }
  }

  /** Sees to the file of before (`settleOldFile`), to be called whenever the
   *  play is on the disk, until it is done. No trouble for the person when
   *  the disk does not take it: nothing of the play is missing. */
  function settling(sceneId: string): () => Promise<void> {
    let isDone = false;
    let hasFailed = false;
    return async () => {
      if (isDone) return;
      try {
        await settleOldFile(files, sceneId, log);
        isDone = true;
      } catch (e) {
        if (!hasFailed) log.add("error", errorFields("keep the old file", e));
        hasFailed = true;
      }
    };
  }

  /** The play in the folder, or a new one. Of a file that holds none, or lacks
   *  something of it, there is a copy before it may be written over. What is
   *  then the play is written at once: what is wrong with a file is told once.
   *  `onStored` is called when the play is on the disk. Rejects when the disk
   *  does not give the files, or has no room for the copy. */
  async function readPlay(
    sceneId: string,
    onStored: () => Promise<void>,
  ): ReturnType<typeof playInFolder> {
    const leftOut = (where: string): void =>
      log.add("value left out", { where });
    const play = await playInFolder(files, sceneId, leftOut);
    for (const { file, reason } of play.refused) {
      const aside = await putAside(sceneId, file);
      log.add("scene put aside", { file: aside, reason });
    }
    if (play.from === null && play.refused.length === 0) return play;
    if (play.from !== PLAY_FILE || play.refused.length > 0) {
      try {
        const text = playText(play.scene, play);
        const path = `${sceneId}/${PLAY_FILE}`;
        await files.write(path, text);
        if ((await (await files.read(path))?.text()) !== text) {
          throw new Error("the play is not what was written");
        }
        log.add("scene taken over", { from: play.from ?? "none" });
      } catch (e) {
        // Nothing is lost: the file it was read from is still there, and the
        // next change of the scene writes all of it, or tells that it cannot.
        log.add("error", errorFields("take over the scene", e));
        return play;
      }
    }
    await onStored();
    return play;
  }

  async function read(sceneId: string): Promise<ReadScene> {
    const onStored = settling(sceneId);
    const play = await readPlay(sceneId, onStored);
    const earlier = await files.read(`${sceneId}/${LOG_FILE}`);
    const earlierLog = (await earlier?.text()) ?? null;
    const opened = await openScene(sceneId, play, {
      files,
      writes,
      log,
      nameAfter: newName,
      onTake: askToPersist,
      onStored,
    });
    return { opened, earlierLog };
  }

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

  /** The same for one that was seen with a mark and that nobody has open.
   *  `false` when it has none any more: another tab was here meanwhile. */
  async function finish(sceneId: string): Promise<boolean> {
    const lock = await hold(sceneId);
    try {
      if (!lock.granted) return true;
      // A mark that cannot be looked for waits for another time.
      const isThere = await isMarked(sceneId).catch(() => null);
      if (isThere === true) await clear(sceneId);
      return isThere !== false;
    } finally {
      lock.release();
      await lock.released;
    }
  }

  /** Whether nothing at all is in the scene: not even the folder of a take,
   *  whatever that holds. */
  async function isBare(sceneId: string): Promise<boolean> {
    if ((await files.list(sceneId)).folders.length > 0) return false;
    return (await contentOf(files, sceneId)) === null;
  }

  /** The scene that `opening` reads, held against other tabs, in place of
   *  `from`. `undo` takes back what `opening` made. */
  async function held<Other extends string = never>(
    sceneId: string,
    from: HeldScene | null,
    opening: () => Promise<ReadScene | Other>,
    undo: () => Promise<void> = () => Promise.resolve(),
  ): Promise<HeldScene | Other | "busy"> {
    await from?.flush();
    const lock = await hold(sceneId);
    if (lock.unanswered) {
      throw new NoLocks(
        "This browser cannot tell whether the scene is open in another tab.",
      );
    }
    if (!lock.granted) return "busy";
    const letGo = async (): Promise<void> => {
      mine.delete(sceneId);
      lock.release();
      await lock.released;
    };
    const before = log.count();
    try {
      const found = await opening();
      if (typeof found === "string") {
        await letGo();
        return found;
      }
      const { opened, earlierLog } = found;
      await from?.leave().catch(async (e: unknown) => {
        await undo();
        throw e;
      });
      // One that is opened again has its own entries.
      log.continueFrom(earlierLog, loggedId === sceneId ? 0 : before);
      loggedId = sceneId;
      mine.add(sceneId);
      return {
        ...opened,
        async leave() {
          await opened.flush();
          await opened.over();
          // One that cannot be looked at stays.
          if (await isBare(sceneId).catch(() => false)) await clear(sceneId);
          await letGo();
        },
        async remove() {
          const isMarkWritten = await markDeleted(sceneId);
          await opened.over();
          const result = await clear(sceneId);
          await letGo();
          return isMarkWritten && result === "unsure" ? "left" : result;
        },
      };
    } catch (e) {
      await letGo();
      throw e;
    }
  }

  /** Deletes a scene that was just made and in which nothing is. */
  async function unmake(sceneId: string): Promise<void> {
    writes.forget(sceneId);
    await files.remove(sceneId).catch(() => undefined);
  }

  /** Written at once: without a scene that was used last the newest is the
   *  one a page opens next time. One that cannot be written must not stand in
   *  front of the others then. */
  async function make(sceneId: string): Promise<ReadScene> {
    try {
      const facts = { playId: sceneId, recorded: new Map<string, number>() };
      const text = playText(NEW_SCENE, facts);
      await writes.write(`${sceneId}/${PLAY_FILE}`, text);
    } catch (e) {
      await unmake(sceneId);
      throw e;
    }
    return read(sceneId);
  }

  async function openNew(
    from: HeldScene | null = null,
  ): Promise<HeldScene | "busy"> {
    if (from !== null) {
      await from.flush();
      if (await isBare(from.sceneId)) return from;
    }
    const sceneId = newName(await sceneIds());
    const opened = await held<never>(
      sceneId,
      from,
      () => make(sceneId),
      () => unmake(sceneId),
    );
    if (opened !== "busy") await remember(opened);
    return opened;
  }

  /** The scene, or `"gone"` when it is not there, or another tab deleted it
   *  while this one was on its way to it. */
  const readIfThere = async (sceneId: string): Promise<ReadScene | "gone"> => {
    const isThere =
      (await sceneIds()).includes(sceneId) && !(await isMarked(sceneId));
    return isThere ? read(sceneId) : "gone";
  };

  /** `newer` are those that this page cannot open. */
  async function openLast(
    newer: ReadonlySet<string> = new Set(),
  ): Promise<HeldScene | "busy"> {
    let last: string | undefined;
    for (const sceneId of await inTurn()) {
      if (newer.has(sceneId)) continue;
      // One that cannot be looked at is not passed over for an older one.
      // Behind the last it only waits for another time.
      const isGone = isMarked(sceneId);
      const isPassed = await (last === undefined
        ? isGone
        : isGone.catch(() => false));
      if (!isPassed) last ??= sceneId;
      else if (!(await finish(sceneId))) return openLast(newer);
    }
    if (last === undefined) return openNew();
    const found = last;
    try {
      const opened = await held(found, null, () => readIfThere(found));
      return opened === "gone" ? await openLast(newer) : opened;
    } catch (e) {
      if (!(e instanceof NewerPlay)) throw e;
      log.add("scene of a newer page", { sceneId: found });
      return openLast(new Set([...newer, found]));
    }
  }

  async function open(
    sceneId: string,
    from: HeldScene | null = null,
  ): Promise<HeldScene | "busy" | "gone"> {
    if (from?.sceneId === sceneId) return from;
    // Not even a lock for a name that no scene has.
    if (!(await sceneIds()).includes(sceneId)) return "gone";
    const opened = await held(sceneId, from, () => readIfThere(sceneId));
    if (typeof opened !== "string") await remember(opened);
    return opened;
  }

  /** Where a scene is open, as the browser says at this moment. */
  async function whereOpen(): Promise<(sceneId: string) => WhereOpen> {
    const asked = await locks?.query?.().catch(() => undefined);
    const names = asked?.held?.map((lock) => lock.name);
    return (sceneId) => {
      if (mine.has(sceneId)) return "here";
      if (names === undefined) return "unknown";
      return names.includes(`${LOCKS}${sceneId}`) ? "elsewhere" : "no";
    };
  }

  async function list(): Promise<ListedScene[]> {
    const where = await whereOpen();
    const all = (await sceneIds()).reverse().map(async (sceneId) => {
      try {
        const content = await contentOf(files, sceneId);
        return content && listed(sceneId, content, where(sceneId));
      } catch (e) {
        log.add("error", errorFields("list the scene", e));
        return listed(sceneId, null, where(sceneId));
      }
    });
    return (await Promise.all(all)).filter((one) => one !== null);
  }

  /** The next page opens what it would open now, whatever comes to be. */
  async function pinNext(): Promise<void> {
    const next = await nextOpened();
    if (next === null || next === (await lastUsed())) return;
    await files.write(LAST_USED_FILE, next);
  }

  async function importFile(
    file: Blob,
    signal?: AbortSignal,
  ): Promise<ImportOutcome> {
    let folder: string | null = null;
    let letGo = (): Promise<void> => Promise.resolve();
    let isWhole = false;
    async function begin(): Promise<string> {
      // A scene that nobody has looked at yet is not the one used last.
      await pinNext();
      const sceneId = newName(await sceneIds());
      const lock = await hold(sceneId);
      if (lock.unanswered) {
        throw new NoLocks(
          "This browser cannot take in a scene: it cannot tell whether one is open in another tab.",
        );
      }
      if (!lock.granted) throw new Error("The new scene could not be held.");
      letGo = async () => {
        lock.release();
        await lock.released;
      };
      folder = sceneId;
      await files.write(`${sceneId}/${IMPORTING_FILE}`, "");
      return sceneId;
    }
    try {
      const leftOut = (where: string): void =>
        log.add("value left out", { where });
      const place = { files, begin, leftOut };
      const outcome = await importScene(file, place, signal);
      const isTaken = outcome.is === "imported";
      if (isTaken) {
        await files.remove(`${outcome.sceneId}/${IMPORTING_FILE}`);
        isWhole = true;
        askToPersist();
      }
      log.add("file opened", {
        outcome: outcome.is === "refused" ? outcome.because : outcome.is,
        skipped: isTaken ? outcome.skipped : null,
      });
      return outcome;
    } finally {
      if (folder !== null && !isWhole) await clear(folder);
      await letGo();
    }
  }

  return {
    openLast: () => openLast(),
    openNew,
    open,
    list,
    importFile,
  };
}
