/**
 * The scenes as the start page has them: what a tap on one does, on "New
 * scene" and on a file, what is said while it runs and what came of it.
 *
 * Sidecar: `scene-cards.ts.md`.
 */

import type { UnknownAction } from "@reduxjs/toolkit";
import { pageActions, type GoingTo, type PageRootState } from "./page-slice";
import type { ImportOutcome } from "./scene-import";
import type { SceneShelf } from "./scene-keeper";
import { copyNumberOf, importedWords, refusalWords } from "./scene-words";

/** None rejects: what went wrong is said on the page. While one of the first
 *  three runs `page.goingTo` says where to, and the others do nothing. */
export interface SceneCards {
  /** Goes over to this scene. */
  open(sceneId: string): Promise<void>;
  /** Goes over to an empty one. */
  begin(): Promise<void>;
  /** Takes in the scene of a file and goes over to it. */
  openFile(file: Blob): Promise<void>;
  /** The file is not wanted any more. */
  callOff(): void;
  /** Lists the scenes anew. */
  refresh(): Promise<void>;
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
  readonly state: () => PageRootState;
  readonly dispatch: (action: UnknownAction) => unknown;
}

const TOO_LATE =
  "It was too late to stop: the scene from the file is on this phone now, among your others.";

export function createSceneCards({
  shelf,
  state,
  dispatch,
}: CardOptions): SceneCards {
  const { wentFor, warned, told, moreShown, nameWritten } = pageActions;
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
    begin: () =>
      go({ is: "new" }, async () => {
        if (await shelf.create()) await refresh();
      }),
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
