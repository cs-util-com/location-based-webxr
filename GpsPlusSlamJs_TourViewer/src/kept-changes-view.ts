/**
 * What the draft keeps without offering it over the opened file: a line for
 * each kind, each with a button that deletes these and nothing else. Drawn
 * from the store (`tour-draft-slice.ts`), on the creator's page and in the
 * desktop editor.
 *
 * @see kept-changes-view.ts.md
 */
import type { UnknownAction } from "@reduxjs/toolkit";

import { leftOutLine, type LeftOutKind } from "./authoring-draft.js";
import { DRAFT_DELETING } from "./draft-edit-gate.js";
import {
  type KeptChanges,
  selectKeptChanges,
  selectTourDraft,
  tourDraftActions,
  type TourDraftState,
} from "./tour-draft-slice.js";

/** Said when a deletion did not land. */
export const KEPT_NOT_DELETED =
  "That could not be deleted: it is still on this device.";

/** The kinds that can be deleted here. A changed station is a part of one
 *  record with the rest of the tour's settings, so it is answered where the
 *  page can show it: over the file that has the station. */
export type DeletableKind = Exclude<LeftOutKind, "stations">;

interface KeptChangesStore {
  getState(): { readonly tourDraft: TourDraftState };
  dispatch(action: UnknownAction): unknown;
  subscribe(listener: () => void): () => void;
}

/** Draws the lines into `container`, hidden while there are none, and keeps
 *  them current. `remove` deletes one kind and resolves whether that landed.
 *  Returns what stops it. */
export function showKeptChanges(options: {
  readonly store: KeptChangesStore;
  readonly container: HTMLElement;
  readonly buttonClass: string;
  readonly remove: (kind: DeletableKind) => Promise<boolean>;
}): () => void {
  const { store, container } = options;
  let drawn: readonly KeptChanges[] | null = null;

  async function deleteKind(kind: DeletableKind): Promise<void> {
    const { generation } = selectTourDraft(store.getState());
    store.dispatch(tourDraftActions.keptDeleteStarted({ generation, kind }));
    const landed = await options.remove(kind).catch(() => false);
    store.dispatch(
      tourDraftActions.keptDeleteEnded({ generation, kind, landed }),
    );
  }

  function row({ kind, count, deleting }: KeptChanges): HTMLElement {
    const line = document.createElement("div");
    line.className = "kept-changes-row";
    const words = document.createElement("p");
    words.textContent =
      deleting === "failed"
        ? `${leftOutLine(kind, count)} ${KEPT_NOT_DELETED}`
        : leftOutLine(kind, count);
    line.append(words);
    if (kind === "stations") return line;
    const button = document.createElement("button");
    button.type = "button";
    button.className = options.buttonClass;
    button.disabled = deleting === "runs";
    button.textContent = button.disabled
      ? DRAFT_DELETING
      : `Delete ${count === 1 ? "it" : "them"} from this device`;
    button.addEventListener("click", () => {
      void deleteKind(kind);
    });
    line.append(button);
    return line;
  }

  function draw(): void {
    const kept = selectKeptChanges(store.getState());
    if (kept === drawn) return;
    drawn = kept;
    container.hidden = kept.length === 0;
    container.replaceChildren(...kept.map(row));
  }
  draw();
  return store.subscribe(draw);
}
