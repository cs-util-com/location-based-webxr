/**
 * The scenes as the start page has them: what a tap on one does, on "New
 * play" and on a file, what is said while it runs and what came of it.
 *
 * Sidecar: `scene-cards.ts.md`.
 */

import type { UnknownAction } from "@reduxjs/toolkit";
import { pageActions, type GoingTo, type PageRootState } from "./page-slice";
import type { ImportOutcome } from "./scene-import";
import type { SceneShelf } from "./scene-keeper";
import { NoLocks, type SceneRemoval } from "./scene-removal";
import { copyNumberOf, importedWords, refusalWords } from "./scene-words";
import { errorFields, type TheaterLog } from "./theater-log";

/** None rejects: what went wrong is said on the page. While one of the first
 *  three runs `page.goingTo` says where to, and the others do nothing. */
export interface SceneCards {
  /** Goes over to this scene. */
  open(sceneId: string): Promise<void>;
  /** Goes over to an empty one; gives whether it is there. */
  begin(): Promise<boolean>;
  /** Takes in the scene of a file and goes over to it. */
  openFile(file: Blob): Promise<void>;
  /** The file is not wanted any more. */
  callOff(): void;
  /** Lists the scenes anew. */
  refresh(): Promise<void>;
  /** Asks whether to delete this scene, which another version of this page
   *  made; any other one is not asked about. */
  askToDelete(sceneId: string): void;
  /** Deletes the one that was asked about. */
  deleteAsked(): Promise<void>;
  /** Shows what else can be done with the open scene, or puts it away. */
  more(isShown: boolean): void;
  /** The name of the open scene as far as it is written; `null`: it stays as
   *  it was. */
  write(name: string | null): void;
  /** The name that is being written, if one is, is done. */
  keepName(): void;
  /** Stores that name as far as it is written: the page may not come back.
   *  Who does goes on with it as it was. */
  storeName(): void;
}

interface CardOptions {
  readonly shelf: SceneShelf;
  /** Deletes a scene of another version of this page (`scene-removal.ts`). */
  readonly remove: SceneRemoval["removeForeign"];
  readonly log: Pick<TheaterLog, "add">;
  readonly state: () => PageRootState;
  readonly dispatch: (action: UnknownAction) => unknown;
}

/** What is said once such a scene is deleted, or was not. */
const DELETED = {
  gone: { said: "The scene is deleted." },
  left: {
    said: "The scene is deleted. Some of its files are still on this phone. They are deleted when this page opens the next time.",
  },
  unsure: {
    reason:
      "It is not certain that the scene is deleted. Look whether it is still in the list.",
  },
  busy: {
    reason: "That scene is open in another tab. Close it there and try again.",
  },
  other: {
    reason: "That scene has changed meanwhile, and was not deleted.",
  },
} as const;
const NOT_DELETED = "The scene could not be deleted. Try again.";

const TOO_LATE =
  "It was too late to stop: the scene from the file is on this phone now, among your others.";

export function createSceneCards({
  shelf,
  remove,
  log,
  state,
  dispatch,
}: CardOptions): SceneCards {
  const { wentFor, warned, told, moreShown, nameWritten } = pageActions;
  const { asked, askedOfListed, begun, ended } = pageActions;
  let calling: AbortController | null = null;

  /** What the scene was called before a name was stored that is still being
   *  written. */
  let before: { readonly name: string } | null = null;

  /** Gives whether the scene has the name that is being written. */
  function storeName(): boolean {
    const { nameDraft } = state().page;
    if (nameDraft === null) return false;
    const { name } = state().theater.document.scene;
    const isStored = shelf.rename(nameDraft);
    if (isStored) before ??= { name: name ?? "" };
    return isStored;
  }
  function keepName(): void {
    // What cannot be stored right now stays in the field.
    if (storeName()) dropDraft();
  }
  function dropDraft(): void {
    before = null;
    dispatch(nameWritten(null));
  }
  function write(name: string | null): void {
    if (name !== null) {
      dispatch(nameWritten(name));
    } else if (before === null || shelf.rename(before.name)) {
      dropDraft();
    }
  }

  const refresh = async (): Promise<void> => void (await shelf.list());

  /** Sets out for something, unless the page is on its way already or cannot
   *  leave where it is. */
  async function go(to: GoingTo, job: () => Promise<unknown>): Promise<void> {
    const { goingTo, busy } = state().page;
    if (goingTo !== null || busy !== null) return;
    keepName();
    dispatch(moreShown(false));
    dispatch(wentFor(to));
    await job();
    dispatch(wentFor(null));
  }

  async function openTaken({
    sceneId,
    skipped,
  }: Extract<ImportOutcome, { is: "imported" }>): Promise<void> {
    dispatch(wentFor({ is: "file", isCalledOff: false, isTaken: true }));
    const isOpen = await shelf.open(sceneId);
    await refresh();
    if (!isOpen) {
      const reason =
        "The scene from the file is on this phone now, but it could not be opened. Tap it to try again.";
      dispatch(warned(reason));
      return;
    }
    const all = state().page.scenes ?? [];
    const taken = all.find((one) => one.sceneId === sceneId);
    const n = taken === undefined ? 1 : copyNumberOf(all, taken);
    dispatch(told(importedWords({ n, skipped, isAlone: all.length < 2 })));
  }

  return {
    open: (sceneId) =>
      go({ is: "scene", sceneId }, async () => {
        await shelf.open(sceneId);
        // Also when it could not be opened: the list was wrong then.
        const { reason } = state().page;
        await refresh();
        if (reason !== null) dispatch(warned(reason));
      }),
    async begin() {
      let isThere = false;
      await go({ is: "new" }, async () => {
        isThere = await shelf.create();
        if (isThere) await refresh();
      });
      return isThere;
    },
    openFile: (file) =>
      go({ is: "file", isCalledOff: false }, async () => {
        calling = new AbortController();
        const { signal } = calling;
        const outcome = await shelf.openFile(file, signal);
        calling = null;
        // Nothing came of it, which is said.
        if (outcome === null) return;
        if (outcome.is === "imported" && signal.aborted) {
          await refresh();
          dispatch(told(TOO_LATE));
        } else if (outcome.is === "imported") await openTaken(outcome);
        else if (outcome.is === "refused") {
          dispatch(warned(refusalWords(outcome)));
        } else dispatch(told("The file was not opened."));
      }),
    callOff() {
      if (calling === null) return;
      calling.abort();
      dispatch(wentFor({ is: "file", isCalledOff: true }));
    },
    refresh,
    askToDelete(sceneId) {
      const { busy, goingTo, scenes } = state().page;
      const one = scenes?.find((scene) => scene.sceneId === sceneId);
      if (busy !== null || goingTo !== null || !one?.isOtherVersion) return;
      keepName();
      dispatch(askedOfListed(sceneId));
    },
    async deleteAsked() {
      const { askingId, busy } = state().page;
      if (askingId === null || busy !== null) return;
      dispatch(begun("listed"));
      let end: { said?: string; reason?: string };
      try {
        const result = await remove(askingId);
        if (result === "gone" || result === "left") {
          log.add("scene deleted", { isAllGone: result === "gone" });
        }
        end = DELETED[result];
      } catch (e) {
        log.add("error", errorFields("delete a scene of the list", e));
        end = { reason: e instanceof NoLocks ? e.message : NOT_DELETED };
      }
      await refresh();
      // Said where it was asked, as long as there is still such a scene.
      const isThere = state().page.scenes?.some(
        (one) => one.sceneId === askingId && one.isOtherVersion,
      );
      if (end.reason === undefined || !isThere) dispatch(asked(null));
      dispatch(ended(end));
    },
    more(isShown) {
      if (state().page.busy !== null) return;
      keepName();
      dispatch(moreShown(isShown));
    },
    write,
    keepName,
    storeName: () => void storeName(),
  };
}
