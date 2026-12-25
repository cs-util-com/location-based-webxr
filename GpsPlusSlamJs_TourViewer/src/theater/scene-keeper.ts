/**
 * The scene of the page on its way to and from the disk: which one is open,
 * the takes a page left behind, keeping a take, what is handed over, and
 * what is deleted for good.
 *
 * Sidecar: `scene-keeper.ts.md`.
 */

import type { UnknownAction } from "@reduxjs/toolkit";
import {
  JSON_FILE_TYPE,
  ZIP_FILE_TYPE,
} from "gps-plus-slam-app-framework/storage";
import {
  binnedTakes,
  keptTakes,
  theaterDocumentActions,
  type TheaterDocumentState,
} from "../theater-document";
import { pageActions, type Deletes, type PageRootState } from "./page-slice";
import { VOICELESS } from "./page-view";
import { exportLog, exportScene } from "./scene-export";
import {
  createTheaterStore,
  type HeldScene,
  type TheaterStore,
} from "./scene-store";
import type { Purged } from "./open-scene";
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
}

interface SceneKeeper {
  /** The last scene of this phone, or why there is none. Never rejects. */
  open(): Promise<void>;
  /** Throws while no scene is open. */
  scene(): HeldScene;
  /** Offers the next take a page left behind, unless one waits for its
   *  decision already. Gives whether it did. */
  offerNext(): boolean;
  /** Writes the scene as it is now, or once a take that is being kept is
   *  decided. */
  saveScene(): void;
  /** Something of the scene is on its way to the disk. */
  isWriting(): boolean;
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

const words = (e: unknown, otherwise: string): string =>
  e instanceof Said ? e.message : diskWords(e, otherwise);

export function createSceneKeeper({
  device,
  log,
  state,
  dispatch,
  step,
  finished,
}: KeeperOptions): SceneKeeper {
  let store: TheaterStore | null = null;
  let held: HeldScene | null = null;
  /** AR may end and begin again while a slow disk still has the last one. */
  let keepsRunning = 0;
  let writesRunning = 0;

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
    writesRunning += 1;
    try {
      return await write;
    } finally {
      writesRunning -= 1;
    }
  }
  /** While a Keep runs its take is undecided here and may be kept on the disk
   *  already: this scene must not land after that one. Every Keep ends with a
   *  write of its own when anything is left to be written.
   *  A write that fails is told by the store. */
  function saveScene(): void {
    if (held === null || keepsRunning > 0) return;
    const saving = held.saveScene(document().scene);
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
    dispatch(pageActions.unusableGone(gone));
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
          const saving = scene().saveScene(document().scene);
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
    const lengths: Record<string, number> = {};
    for (const { takeId } of keptTakes(opened.scene)) {
      // One that cannot be read is told where it is played.
      const take = await opened.read(takeId).catch(() => null);
      if (take !== null) lengths[takeId] = take.lengthS;
    }
    if (held === opened) dispatch(pageActions.lengthsRead(lengths));
  }

  function adopt(opened: HeldScene): void {
    held = opened;
    dispatch(theaterDocumentActions.sceneOpened(opened.scene));
    const lost = opened.unusable.filter((one) => one.reason !== "empty");
    dispatch(
      sceneChanged({
        scene: { is: "open" },
        waiting: opened.found,
        unusable: lost.map((one) => one.takeId),
      }),
    );
    offerNext();
    void clearAway(opened);
    void measure(opened);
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

  /** Hands over the scene or the log; gives the name of the file. */
  async function handOver(kind: "zip" | "log"): Promise<string> {
    const text = log.text();
    const now = new Date();
    const file =
      kind === "zip"
        ? await exportScene(scene(), document().scene, text, now)
        : exportLog(held?.sceneId ?? "none", text, now);
    const type = kind === "zip" ? ZIP_FILE_TYPE : JSON_FILE_TYPE;
    if (!(await device.handOver(file, type))) throw new Said(NOT_SAVED);
    return file.name;
  }

  /** Does what a button outside of AR asked for, and says what came of it. */
  async function run(
    kind: "zip" | "log" | "writes" | Deletes,
    otherwise: string,
    job: () => Promise<string>,
  ): Promise<void> {
    if (state().page.busy !== null) return;
    dispatch(begun(kind));
    try {
      dispatch(ended({ said: await job() }));
    } catch (e) {
      failed(kind, e);
      dispatch(ended({ reason: words(e, otherwise) }));
    }
  }

  async function open(): Promise<void> {
    dispatch(sceneChanged({ scene: { is: "opening" } }));
    try {
      store ??= await makeStore();
      const opened = await store.openLast();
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

  return {
    open,
    scene,
    offerNext,
    saveScene,
    isWriting: () => writesRunning > 0 || keepsRunning > 0,
    saveLog,
    async keep() {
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
          const { scene: withIt } = next.state.document;
          await scene().saveScene(withIt);
          written = JSON.stringify(withIt);
        }
        keepsRunning -= 1;
      } catch (e) {
        keepsRunning -= 1;
        failed("keep", e);
        step({ type: "failed", takeId });
        // Its take waits again, in the file too.
        saveScene();
        const reason = words(e, "The take could not be saved. Try again.");
        dispatch(warned(reason));
        return;
      }
      // AR may have ended meanwhile, or a voice was withdrawn.
      const isKept = step(done);
      if (!isKept || JSON.stringify(document().scene) !== written) saveScene();
    },
    async exportInAr() {
      if (!step({ type: "export" })) return;
      try {
        dispatch(pageActions.fileWritten(await handOver("zip")));
        step({ type: "done", takeId: null });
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
        async () => `Saved as ${await handOver(kind)}.`,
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
