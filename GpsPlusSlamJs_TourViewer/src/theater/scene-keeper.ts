/**
 * The scene of the page on its way to and from the disk: which one is open,
 * going over to another one, the takes a page left behind, keeping a take,
 * what is handed over, and what is deleted for good.
 *
 * Sidecar: `scene-keeper.ts.md`.
 */

import { called } from "./actor-words";
import type { UnknownAction } from "@reduxjs/toolkit";
import {
  JSON_FILE_TYPE,
  ZIP_FILE_TYPE,
} from "gps-plus-slam-app-framework/storage";
import {
  binnedTakes,
  keptTakes,
  sceneToStore,
  theaterDocumentActions,
  type TheaterDocumentState,
} from "../theater-document";
import {
  isAllInPlay,
  pageActions,
  undecidedTakes,
  type Deletes,
  type PageRootState,
} from "./page-slice";
import { VOICELESS } from "./page-view";
import { exportLog, exportScene } from "./scene-export";
import { markNow } from "./last-copy";
import type { ImportOutcome } from "./scene-import";
import type { ListedScene } from "./scene-list";
import { count } from "./scene-words";
import {
  createTheaterStore,
  NoLocks,
  type HeldScene,
  type TheaterStore,
} from "./scene-store";
import type { Purged } from "./open-scene";
import { OtherVersion } from "./play-file";
import { joinedFeet, NO_JOINT } from "./joint";
import { isActedAtBase } from "./pins";
import type { TakeStart } from "./take-files";
import { diskWords } from "./take-maker";
import type { TheaterDevice } from "./theater-device";
import { errorFields, type TheaterLog } from "./theater-log";
import {
  purgeBegun,
  stepTheater,
  type FlowEvent,
} from "./theater-session-slice";

interface KeeperOptions {
  readonly device: Pick<
    TheaterDevice,
    "files" | "locks" | "persist" | "handOver"
  >;
  readonly log: TheaterLog;
  readonly state: () => PageRootState;
  readonly dispatch: (action: UnknownAction) => unknown;
  /** One event of the flow; `false` when it leads nowhere. */
  readonly step: (event: FlowEvent) => boolean;
  /** Resolves when the recorder has given all of the last take. */
  readonly finished: () => Promise<void>;
  /** Another scene is open now. */
  readonly opened: () => void;
}

/** The scenes of this phone. Only outside of AR and while nothing else runs
 *  one is opened, made, taken in or named; asked at another time nothing
 *  happens. None rejects: why something failed is said in the page's state. */
export interface SceneShelf {
  /** Every scene in which there is something, the newest first; `null` when
   *  they cannot be read. */
  list(): Promise<readonly ListedScene[] | null>;
  /** Goes over to this scene; gives whether the page has it now. If not, the
   *  one before is still open, as it was. */
  open(sceneId: string): Promise<boolean>;
  /** Goes over to an empty scene: the one that is open when it is empty. */
  create(): Promise<boolean>;
  /** Makes a new scene out of a file and opens none. What came of it is for
   *  the caller to say; `null`: nothing was begun, or the disk failed, which
   *  is said. */
  openFile(file: Blob, signal?: AbortSignal): Promise<ImportOutcome | null>;
  /** Names the scene that is open; a text without a letter takes the name
   *  away. Gives whether it could. */
  rename(text: string): boolean;
}

interface SceneKeeper {
  /** The last scene of this phone, or why there is none. Never rejects. */
  open(): Promise<void>;
  readonly scenes: SceneShelf;
  /** The picture of a figure of any scene of this phone; `null` when there is
   *  none. Rejects when the disk does not give it. */
  readPicture(sceneId: string, figureId: string): Promise<Blob | null>;
  /** Throws while no scene is open. */
  scene(): HeldScene;
  /** Offers the next take a page left behind, unless one waits for its
   *  decision already. Gives whether it did. */
  offerNext(): boolean;
  /** Writes the scene and the takes that wait as they are now, or once a take
   *  that is being kept is decided. */
  saveScene(): void;
  /** Something of the scene is on its way to the disk. */
  isWriting(): boolean;
  /** Resolves when nothing of the scene is on its way to the disk. */
  written(): Promise<void>;
  saveLog(): void;
  /** Keeps the take that waits: it counts as kept when all of it and the
   *  scene that names it are on the disk. */
  keep(): Promise<void>;
  /** Hands the scene over, in AR. */
  exportInAr(): Promise<void>;
  /** The same outside of AR, and the log alone. */
  saveFile(kind: "zip" | "log"): Promise<void>;
  /** Writes what is not on the disk yet. */
  writeAgain(): Promise<void>;
  /** Deletes what the person is being asked about. */
  confirm(): Promise<void>;
}

/** Said to the person as it is. */
class Said extends Error {}

const NOT_SAVED = "The file was not saved. Try again when you want it.";
const HELD = "What you recorded is held only by this page: keep it open";
const NO_ROOM = `There is no room left on this phone. ${HELD}, free some space and write it again.`;
const NOT_WRITTEN = `Something could not be written. ${HELD} and write it again.`;

const LEFT =
  "Some of the files are still on this phone. They are deleted when this page opens the next time.";

const STILL_THERE =
  "The scene could not be deleted. What was not saved before is gone. Try again.";
const NOT_KNOWN =
  "It is not certain that the scene is deleted. Open this page again to see whether it is still there.";

const ELSEWHERE =
  "That scene is open in another tab. Close it there and try again.";
const GONE = "That scene is not on this phone any more.";
const NOT_CHANGED = "The other scene could not be opened. Try again.";

const words = (e: unknown, otherwise: string): string =>
  e instanceof Said || e instanceof NoLocks || e instanceof OtherVersion
    ? e.message
    : diskWords(e, otherwise);

const inWords = new Intl.ListFormat("en");

/** A file that is on its way to where the person wants it. */
interface Saved {
  readonly words: string;
  readonly name: string;
  /** All that is in it can be opened again. */
  readonly isCopy: boolean;
}

type Lacks = Pick<
  Awaited<ReturnType<typeof exportScene>>,
  "notWhole" | "unreadable" | "pictureless"
>;

/** What is wrong with a file; empty for nothing. */
function warningOf({ notWhole, unreadable, pictureless }: Lacks): string {
  if (notWhole.length > 0) {
    const whose = inWords.format(notWhole.map(called));
    return ` Not every take of ${whose} is whole, so this file cannot be opened again.`;
  }
  const recordings = count(unreadable, "recording", "recordings");
  const they = unreadable === 1 ? "that" : "they";
  const ofTakes = ` It holds what is there of ${recordings} that cannot be read here, but ${they} cannot be opened from it.`;
  const figures = count(pictureless, "figure", "figures");
  const ofPictures =
    pictureless === 1
      ? ` The picture of ${figures} is not in it, for it is missing or cannot be read here.`
      : ` The pictures of ${figures} are not in it, for they are missing or cannot be read here.`;
  return `${unreadable > 0 ? ofTakes : ""}${pictureless > 0 ? ofPictures : ""}`;
}

function savedAs(name: string, lacks?: Lacks): Saved {
  const warning = lacks ? warningOf(lacks) : "";
  return {
    words: `Saved as ${name}.${warning}`,
    name,
    isCopy: warning === "",
  };
}

export function createSceneKeeper({
  device,
  log,
  state,
  dispatch,
  step,
  finished,
  opened: hasOpened,
}: KeeperOptions): SceneKeeper {
  let store: Promise<TheaterStore> | null = null;
  let held: HeldScene | null = null;
  /** AR may end and begin again while a slow disk still has the last one. */
  let keepsRunning = 0;
  const writes = new Set<Promise<unknown>>();
  /** What still reads or writes the scene that is open. */
  const running = new Set<Promise<void>>();

  const { sceneChanged, begun, ended, warned } = pageActions;
  const document = (): TheaterDocumentState => state().theater.document;
  const failed = (where: string, e: unknown): void =>
    log.add("error", errorFields(where, e));

  function scene(): HeldScene {
    if (held === null) throw new Error("no scene is open");
    return held;
  }
  const isOpen = (sceneId: string): boolean => held?.sceneId === sceneId;
  async function writing<T>(write: Promise<T>): Promise<T> {
    writes.add(write);
    try {
      return await write;
    } finally {
      writes.delete(write);
    }
  }
  async function allWritten(): Promise<void> {
    while (running.size + writes.size > 0) {
      await Promise.allSettled([...running, ...writes]);
    }
  }
  function tracked(job: Promise<void>): Promise<void> {
    running.add(job);
    const over = (): void => void running.delete(job);
    void job.then(over, over);
    return job;
  }
  /** What the scene's file has when the page is in `s`: the scene, and the
   *  takes nobody has decided about, as they are now. */
  const toStore = (s: PageRootState): Parameters<HeldScene["saveScene"]> => [
    sceneToStore(s.theater.document),
    undecidedTakes(s),
  ];
  /** While a Keep runs its take is undecided here and may be kept on the disk
   *  already: this scene must not land after that one. Every Keep ends with a
   *  write of its own when anything is left to be written.
   *  A write that fails is told by the store. */
  function saveScene(): void {
    if (held === null || keepsRunning > 0) return;
    const saving = held.saveScene(...toStore(state()));
    void writing(saving).catch(() => undefined);
  }
  function saveLog(): void {
    void held?.saveLog(log.text()).catch(() => undefined);
  }

  /** Whether the take that waits was acted where the base has put its actor,
   *  so that the base must not move it. */
  function isActedThere({ stand }: TakeStart): boolean {
    const { scene: known, draft } = document();
    const base = known.actors.find(
      (actor) => actor.actorId === draft?.actorId,
    )?.base;
    if (base === undefined) return false;
    const [x, z] = stand.startPoint;
    const joint = draft?.joint ?? NO_JOINT;
    return isActedAtBase(base, joinedFeet(joint, [x, stand.surfaceY, z]));
  }

  function offerNext(): boolean {
    while (document().draft === null) {
      const [next] = state().page.waiting;
      if (next === undefined) return false;
      dispatch(theaterDocumentActions.takeRecorded(next));
      dispatch(pageActions.offered());
      if (document().draft !== null) return true;
      const reason = `${next.takeId} cannot be offered`;
      const { state: from } = state().theater.session;
      log.add("refused", { state: from, event: "offer", reason });
    }
    return false;
  }

  /** Deletes the files of those of `ids` that are not in the scene, and lets
   *  the scene forget them. */
  async function purge(
    opened: HeldScene,
    ids: readonly string[],
  ): Promise<Purged> {
    let purged: Purged = { gone: [], failed: ids };
    dispatch(purgeBegun());
    try {
      purged = await opened.purge(document, ids);
    } catch (e) {
      failed("purge", e);
    } finally {
      const takeIds = purged.gone;
      dispatch(theaterDocumentActions.takesPurged({ takeIds }));
      dispatch(pageActions.unusableGone(takeIds));
    }
    const { gone, failed: notGone } = purged;
    log.add("takes purged", {
      asked: ids.length,
      gone: gone.length,
      failed: notGone.length,
    });
    return purged;
  }

  /** Deletes the folders in which nobody ever spoke. */
  async function clearAway(opened: HeldScene): Promise<void> {
    const empty = opened.unusable.filter((one) => one.reason === "empty");
    if (empty.length === 0) return;
    await purge(
      opened,
      empty.map((one) => one.takeId),
    );
  }

  /** The same because the person said so: `done`, and what is left. Throws
   *  what to say when some of them are still there. */
  async function purgeAsked(
    ids: readonly string[],
    [one, many]: readonly [one: string, many: string],
    done: string,
  ): Promise<string> {
    const { gone, failed: notGone } = await purge(scene(), ids);
    const left = notGone.filter((takeId) => !gone.includes(takeId)).length;
    if (left > 0) {
      const what = left === 1 ? `1 ${one}` : `${left} ${many}`;
      throw new Said(`${what} could not be deleted. Try again.`);
    }
    dispatch(pageActions.asked(null));
    return notGone.length === 0 ? done : `${done} ${LEFT}`;
  }

  const deleting: Readonly<Record<Deletes, () => Promise<string>>> = {
    async bin() {
      const { takes } = document().scene;
      const ids = binnedTakes(document().scene).map((take) => take.takeId);
      try {
        return await purgeAsked(ids, ["take", "takes"], "The bin is empty.");
      } finally {
        // Told by the store when it fails; the next page can empty it again.
        const isChanged = document().scene.takes !== takes;
        if (isChanged) {
          const saving = scene().saveScene(...toStore(state()));
          await saving.catch(() => undefined);
        }
      }
    },
    lost() {
      const ids = state().page.unusable;
      return purgeAsked(
        ids,
        ["recording", "recordings"],
        ids.length === 1
          ? "The recording is deleted."
          : "The recordings are deleted.",
      );
    },
    async scene() {
      const { sceneId } = scene();
      const result = await scene().remove();
      const isAllGone = result === "gone";
      if (result !== "unsure") log.add("scene deleted", { isAllGone });
      held = null;
      dispatch(theaterDocumentActions.sceneDeleted());
      await open();
      if (result === "unsure") {
        const isBack = isOpen(sceneId);
        throw new Said(isBack ? STILL_THERE : NOT_KNOWN);
      }
      const done = "The scene is deleted.";
      return isAllGone ? done : `${done} ${LEFT}`;
    },
  };

  /** Reads how long the recordings of the scene are: what lies behind a cut is
   *  in no file that leaves this phone, and that has to be said. */
  async function measure(opened: HeldScene): Promise<void> {
    const lengths: [takeId: string, recordedS: number][] = [];
    for (const { takeId } of keptTakes(opened.scene)) {
      // One that cannot be read is told where it is played.
      const take = await opened.read(takeId).catch(() => null);
      if (take !== null) lengths.push([takeId, take.recordedS]);
    }
    const read = Object.fromEntries(lengths);
    if (held === opened) dispatch(pageActions.lengthsRead(read));
  }

  function adopt(opened: HeldScene): void {
    held = opened;
    dispatch(theaterDocumentActions.sceneOpened(opened.scene));
    const lost = opened.unusable.filter((one) => one.reason !== "empty");
    dispatch(
      sceneChanged({
        scene: { is: "open" },
        sceneId: opened.sceneId,
        waiting: opened.found,
        unusable: lost.map((one) => one.takeId),
        unread: opened.unread,
        refused: opened.refused,
        copy: opened.copy,
      }),
    );
    // Somebody was put on an empty stage and taken off again.
    if (isAllInPlay(state())) dispatch(theaterDocumentActions.castLeft());
    offerNext();
    void tracked(clearAway(opened));
    void measure(opened);
    hasOpened();
  }

  const makeStore = async (): Promise<TheaterStore> =>
    createTheaterStore({
      files: await device.files(),
      locks: device.locks,
      log,
      persist: device.persist,
      onPersisted: (isKept) => dispatch(pageActions.persistAnswered(isKept)),
      onTrouble(e) {
        const isFull = e?.name === "QuotaExceededError";
        const trouble = isFull ? NO_ROOM : NOT_WRITTEN;
        dispatch(pageActions.troubled(e === null ? null : trouble));
      },
    });

  const theStore = (): Promise<TheaterStore> =>
    (store ??= makeStore().catch((e: unknown) => {
      store = null;
      throw e;
    }));

  /** Hands over the log. */
  async function handOverLog(): Promise<Saved> {
    const id = held?.sceneId ?? "none";
    const file = exportLog(id, log.text(), new Date());
    if (!(await device.handOver(file, JSON_FILE_TYPE))) {
      throw new Said(NOT_SAVED);
    }
    return savedAs(file.name);
  }

  /** Hands over the scene, and notes that there is a copy of it once the file
   *  has left the page and can be opened again. */
  async function handOverScene(): Promise<Saved> {
    // AR may have ended with a take that is still on its way.
    await finished();
    const from = scene();
    const now = new Date();
    // What the file holds: the scene may change while it is on its way.
    const of = markNow(state());
    const { unusable, unread } = state().page;
    const waiting = [...undecidedTakes(state()), ...unread];
    const { name, blob, ...lacks } = await exportScene(
      from,
      sceneToStore(document()),
      log.text(),
      now,
      { unusable, waiting },
    );
    if (!(await device.handOver({ name, blob }, ZIP_FILE_TYPE))) {
      throw new Said(NOT_SAVED);
    }
    const saved = savedAs(name, lacks);
    if (saved.isCopy) {
      const copy = { atMs: now.getTime(), of };
      if (held === from) dispatch(pageActions.copySaved(copy));
      void from.noteCopy(copy);
    }
    return saved;
  }

  /** Does what a button outside of AR asked for, and says what came of it. */
  async function run(
    kind: "zip" | "log" | "writes" | "scenes" | Deletes,
    otherwise: string,
    job: () => Promise<string | null>,
  ): Promise<void> {
    if (state().page.busy !== null) return;
    dispatch(begun(kind));
    try {
      const said = await job();
      dispatch(ended(said === null ? {} : { said }));
    } catch (e) {
      failed(kind, e);
      dispatch(ended({ reason: words(e, otherwise) }));
    }
  }

  async function open(): Promise<void> {
    // The page is on its way to a scene, which it holds already.
    if (state().page.busy === "scenes") return;
    dispatch(sceneChanged({ scene: { is: "opening" } }));
    try {
      const opened = await (await theStore()).openLast();
      if (opened === "busy") {
        dispatch(sceneChanged({ scene: { is: "busy" } }));
      } else {
        adopt(opened);
      }
    } catch (e) {
      failed("open the scene", e);
      const why = e instanceof Error ? e.message : String(e);
      dispatch(sceneChanged({ scene: { is: "failed", why } }));
    }
  }

  /** Whether the page may turn to another scene. */
  const isFree = (): boolean =>
    state().theater.session.state === "not-in-ar" &&
    state().page.busy === null &&
    state().page.scene.is !== "opening";

  /** Goes over to what `opening` gives. The history, the takes that wait and
   *  what is said belong to one scene: they are forgotten only when the other
   *  one is there. */
  async function change(
    opening: (
      from: TheaterStore,
      before: HeldScene | null,
    ) => Promise<HeldScene | "busy" | "gone">,
  ): Promise<boolean> {
    if (!isFree()) return false;
    let isThere = false;
    await run("scenes", NOT_CHANGED, async () => {
      const from = await theStore();
      // AR may have ended with a take that is still on its way.
      await finished();
      while (running.size > 0) await Promise.allSettled(running);
      saveLog();
      const next = await opening(from, held);
      if (next === "busy") throw new Said(ELSEWHERE);
      if (next === "gone") throw new Said(GONE);
      isThere = true;
      if (next === held) return null;
      dispatch(theaterDocumentActions.sceneLeft());
      adopt(next);
      saveLog();
      return null;
    });
    return isThere;
  }

  let listsAsked = 0;
  const scenes: SceneShelf = {
    async list() {
      listsAsked += 1;
      const mine = listsAsked;
      dispatch(pageActions.listing());
      try {
        const all = await (await theStore()).list();
        // One that was asked for earlier can come later.
        if (mine === listsAsked) dispatch(pageActions.scenesListed(all));
        return all;
      } catch (e) {
        failed("list the scenes", e);
        if (mine === listsAsked) dispatch(pageActions.listFailed());
        return null;
      }
    },
    open: (sceneId) => change((from, before) => from.open(sceneId, before)),
    create: () => change((from, before) => from.openNew(before)),
    async openFile(file, signal) {
      if (!isFree()) return null;
      let outcome: ImportOutcome | null = null;
      const otherwise = "The file could not be opened. Try again.";
      await run("scenes", otherwise, async () => {
        outcome = await (await theStore()).importFile(file, signal);
        return null;
      });
      saveLog();
      return outcome;
    },
    rename(text) {
      if (held === null || !isFree()) return false;
      dispatch(theaterDocumentActions.sceneNamed(text));
      saveScene();
      return true;
    },
  };

  async function keep(): Promise<void> {
    const takeId = document().draft?.takeId ?? "";
    if (!step({ type: "keep" })) return;
    let done: Extract<FlowEvent, { type: "done" }> = { type: "done", takeId };
    keepsRunning += 1;
    let written = "";
    try {
      await finished();
      const take = await scene().read(takeId);
      if (take?.voiceChunks === 0) throw new Said(VOICELESS);
      const asActed = take !== null && isActedThere(take.start);
      done = { ...done, asActed };
      await scene().save(takeId);
      const next = stepTheater(state().theater, done);
      if (next.refusal === null) {
        const withIt = toStore({ ...state(), theater: next.state });
        await scene().saveScene(...withIt);
        written = JSON.stringify(withIt);
      }
      keepsRunning -= 1;
    } catch (e) {
      keepsRunning -= 1;
      failed("keep", e);
      step({ type: "failed", takeId });
      // The file says again what it said of its take.
      saveScene();
      const reason = words(e, "The take could not be saved. Try again.");
      dispatch(warned(reason));
      return;
    }
    // AR may have ended meanwhile, or a voice was withdrawn.
    const isKept = step(done);
    const isWritten = JSON.stringify(toStore(state())) === written;
    if (!isKept || !isWritten) saveScene();
  }

  return {
    open,
    scenes,
    readPicture: async (...of) => (await theStore()).readPicture(...of),
    scene,
    offerNext,
    saveScene,
    isWriting: () => writes.size > 0 || keepsRunning > 0,
    written: allWritten,
    saveLog,
    keep: () => tracked(keep()),
    async exportInAr() {
      if (!step({ type: "export" })) return;
      const from = held;
      try {
        const saved = await handOverScene();
        // The page may have left AR and turned to another scene.
        if (held === from) dispatch(pageActions.fileWritten(saved.name));
        step({ type: "done", takeId: null });
        if (held === from && !saved.isCopy) dispatch(warned(saved.words));
      } catch (e) {
        failed("export", e);
        step({ type: "failed", takeId: null });
        dispatch(warned(words(e, "The file could not be written. Try again.")));
      }
    },
    saveFile: (kind) =>
      run(
        kind,
        "The file could not be written. Try again.",
        async () =>
          (await (kind === "zip" ? handOverScene() : handOverLog())).words,
      ),
    writeAgain: () =>
      run("writes", "It still cannot be written.", async () => {
        await writing(scene().flush());
        return "Everything is written.";
      }),
    async confirm() {
      const { asking } = state().page;
      if (asking === null) return;
      const what = asking === "scene" ? "The scene" : "This";
      await run(
        asking,
        `${what} could not be deleted. Try again.`,
        deleting[asking],
      );
    },
  };
}
