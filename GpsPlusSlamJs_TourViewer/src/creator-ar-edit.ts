/**
 * Editing the selected item or station in AR, as the creator's page drives
 * it: "Edit"
 * loads the sheet's code and opens it, and the sheet follows the page's
 * store from then on. What is open is the store's
 * (`creator-selection-slice.ts`).
 *
 * @see creator-ar-edit.ts.md
 */
import { createLogger } from "gps-plus-slam-app-framework/utils/logger";

import { HostOutOfReach, type ArEditLoader } from "./ar-edit-loader.js";
import type { ArSheet, ArSheetHost } from "./ar-gesture-host.js";
import {
  creatorSelectionActions,
  selectCreatorSheet,
} from "./creator-selection-slice.js";

const log = createLogger("creator-ar-edit");

/** Said when there was no connection for the sheet's code. */
export const SHEET_NOT_LOADED =
  "The editing did not load. Check the connection, then tap Edit again.";

/** Said when its code broke off on the way or did not start: the browser
 *  does not fetch it again for this page. */
export const SHEET_BROKEN =
  "The editing did not load. Tap Done, then reload the page to edit.";

export interface CreatorArEdit {
  /** "Edit" was tapped. */
  open(): void;
  /** An "Edit" may come (a creator's tour opened, an AR visit began, an item
   *  was tapped): loads the code when nothing else is to do. */
  ahead(): void;
  /** The page's store changed. */
  follow(): void;
  /** Closes the sheet; what is still being typed is written first. */
  close(): void;
  /** Whether the sheet, open or closed, keeps a typed text that the tour
   *  refused: it stands in its field and nowhere else. */
  holdsText(): boolean;
}

export function wireCreatorArEdit(deps: {
  readonly loader: ArEditLoader;
  readonly host: ArSheetHost;
}): CreatorArEdit {
  const { loader, host } = deps;
  const { store } = host.ctx;
  const state = () => selectCreatorSheet(store.getState());
  let sheet: ArSheet | null = null;

  function open(): void {
    if (state() !== "closed") return;
    store.dispatch(creatorSelectionActions.sheetOpening());
    if (state() !== "opening") return;
    loader
      .load()
      .then((part) => {
        sheet ??= part.createArSheet(host);
        store.dispatch(creatorSelectionActions.sheetOpened());
      })
      .catch((error: unknown) => {
        log.error("The AR editing sheet did not open:", error);
        // Given up meanwhile: nobody waits for it.
        if (state() === "closed") return;
        store.dispatch(creatorSelectionActions.sheetClosed());
        host.say(
          error instanceof HostOutOfReach ? SHEET_NOT_LOADED : SHEET_BROKEN,
        );
      });
  }

  return {
    open,
    ahead: () => {
      loader.ahead();
    },
    follow: () => {
      sheet?.follow();
    },
    close: () => {
      if (state() === "closed") return;
      store.dispatch(creatorSelectionActions.sheetClosed());
      // The page follows its store by itself; this holds without that.
      sheet?.follow();
    },
    holdsText: () => sheet?.holdsText() ?? false,
  };
}
