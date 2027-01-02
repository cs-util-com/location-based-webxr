/**
 * "Add" in AR, as the creator's page drives it: a press loads the list's
 * code (the late part of the page, `ar-edit-loader.ts`) and opens it. The
 * list follows the page's store from then on, which says whether it is open
 * (`creator-add-slice.ts`).
 *
 * @see creator-ar-add.ts.md
 */
import { createLogger } from "gps-plus-slam-app-framework/utils/logger";

import type { ArAddHost, ArAddList } from "./ar-add-host.js";
import type { ArEditLoader } from "./ar-edit-loader.js";
import { HostOutOfReach } from "./code-in-time.js";
import {
  creatorAddActions,
  selectCreatorAddList,
} from "./creator-add-slice.js";

const log = createLogger("creator-ar-add");

/** Said when there was no connection for the list's code. */
export const ADD_NOT_LOADED =
  "The list did not load. Check the connection, then tap Add again.";

/** Said when its code broke off on the way or did not start: the browser
 *  does not fetch it again for this page. */
export const ADD_BROKEN =
  "The list did not load. Tap Done, then reload the page to add something.";

/** The button's word, and while the code is on its way. */
const ADD = "Add";
const ADD_OPENING = "Opening…";
/** While a chosen file is read into the tour. */
const ADD_READING = "Reading…";

export interface CreatorArAdd {
  /** The page's store changed, or the button was drawn anew. */
  follow(): void;
  /** The visit ends: the list goes. */
  endVisit(): void;
}

export function wireCreatorArAdd(deps: {
  readonly loader: ArEditLoader;
  readonly host: ArAddHost;
  readonly button: HTMLButtonElement;
  /** The button's word; absent: it has none. */
  readonly label?: Pick<HTMLElement, "textContent"> | undefined;
  /** An item may be placed now: asked at the press. */
  readonly allowed: () => boolean;
  /** "Add" was pressed and its list is on its way: a sheet still on its own
   *  way must not come over it. */
  readonly pressed: () => void;
}): CreatorArAdd {
  const { loader, host, button, label } = deps;
  const { store } = host.ctx;
  const state = () => selectCreatorAddList(store.getState());
  let list: ArAddList | null = null;

  function follow(): void {
    const opening = state() === "opening";
    const { reading } = store.getState().creatorAdd;
    const busy = opening || reading;
    if (busy) button.disabled = true;
    button.setAttribute("aria-busy", String(busy));
    const word = reading ? ADD_READING : opening ? ADD_OPENING : ADD;
    if (label !== undefined && label.textContent !== word) {
      label.textContent = word;
    }
    list?.follow();
  }

  button.addEventListener("click", () => {
    if (state() !== "closed" || !deps.allowed()) return;
    if (store.getState().creatorAdd.reading) return;
    deps.pressed();
    store.dispatch(creatorAddActions.listOpening());
    loader
      .load()
      .then((part) => {
        list ??= part.createArAddList(host);
        store.dispatch(creatorAddActions.listOpened());
      })
      .catch((error: unknown) => {
        log.error("The list of what can be added did not open:", error);
        // Given up meanwhile: nobody waits for it.
        if (state() === "closed") return;
        store.dispatch(creatorAddActions.listClosed());
        host.say(error instanceof HostOutOfReach ? ADD_NOT_LOADED : ADD_BROKEN);
      });
  });

  return {
    follow,
    endVisit: () => {
      if (state() !== "closed") store.dispatch(creatorAddActions.listClosed());
    },
  };
}
