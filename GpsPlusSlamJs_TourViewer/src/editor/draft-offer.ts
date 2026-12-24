/**
 * The desktop editor's draft question: what its three answers do, apart
 * from the dialog that shows them (`draft-dialog.ts`). Its status is the
 * store's draft question (`tour-draft-slice.ts`), shared with the phone
 * page, and the view is drawn from that slice. The question is answered
 * before anything is edited: until "Restore" or "Delete it" the store's
 * gate refuses every edit (`draft-edit-gate.ts`), and the first try to make
 * one shows the question again after "Just look".
 *
 * @see draft-offer.ts.md
 */
import type { UnknownAction } from "@reduxjs/toolkit";

import type { DraftEditGate } from "../draft-edit-gate.js";
import {
  selectDraftOffer,
  tourDraftActions,
  type TourDraftState,
} from "../tour-draft-slice.js";

/** What the offer shows; null: hidden. */
export interface DraftOfferView {
  readonly text: string;
  /** "Delete it" runs: every answer is off, and it reads `DRAFT_DELETING`. */
  readonly deleting: boolean;
  /** Why the last answer (Restore, "Delete it") failed; null: none did. */
  readonly failed: string | null;
  /** Restore broke off: only a reload of the page goes on. */
  readonly reloadOnly: boolean;
}

export interface DraftOfferAnswers {
  restore(): void;
  /** The tour can be seen, copied and shared as it is, not changed. */
  justLook(): void;
  deleteIt(): Promise<void>;
  /** The page loaded again; only after a Restore that broke off. Ends once
   *  the page was asked to go: the creator may still stay. */
  reload(): Promise<void>;
}

/** The answers of an offer the store refused: each does nothing. */
const NO_ANSWERS: DraftOfferAnswers = {
  restore: () => undefined,
  justLook: () => undefined,
  deleteIt: () => Promise.resolve(),
  reload: () => Promise.resolve(),
};

export function createDraftOffer(deps: {
  /** The page's store: the offer is its draft question (`tourDraft`). */
  store: {
    dispatch(action: UnknownAction): unknown;
    getState(): { readonly tourDraft: TourDraftState };
    subscribe(listener: () => void): () => void;
    /** Its edit gate: it refuses every edit while the draft is undecided. */
    readonly draftGate: Pick<DraftEditGate, "hold" | "release">;
  };
  /** The question this offer answers: the store's `generation` when the
   *  page started reading the draft. */
  question: number;
  /** The offer's own words. */
  text: string;
  render(view: DraftOfferView | null): void;
  /** A line for the creator. */
  say(text: string): void;
  /** Whether the offer's tour is still the one open. */
  current(): boolean;
  /** Puts the draft back: how many changes, and the line saying so. It may
   *  throw, also after a part came back: the question then ends with a
   *  reload. */
  restore(): { count: number; line: string };
  /** "Delete it"'s removal; whether it landed. */
  discard(): Promise<boolean>;
  discardFailed: string;
  /** Said when `restore` threw. */
  restoreFailed: string;
  reload(): Promise<void>;
  /** A Restore put `count` changes back. */
  changed(count: number): void;
}): DraftOfferAnswers {
  const { store, question: generation } = deps;
  const gate = store.draftGate;
  const draft = (): TourDraftState => store.getState().tourDraft;
  /** This offer's question, and its offer showing ("Delete it" may run). */
  const showing = (): boolean =>
    draft().generation === generation && draft().status === "offered";

  const failedLine = {
    restore: deps.restoreFailed,
    delete: deps.discardFailed,
  };

  // The view is drawn from the store, whoever moved it: a refused edit, an
  // answer here, the next tour's read.
  let drawn: DraftOfferView | null = null;
  let unsubscribe: (() => void) | null = null;
  const draw = (): void => {
    const shown =
      draft().generation === generation
        ? selectDraftOffer(store.getState())
        : null;
    const view: DraftOfferView | null =
      shown === null
        ? null
        : {
            text: shown.text,
            deleting: shown.deleting,
            failed: shown.failed === null ? null : failedLine[shown.failed],
            reloadOnly: shown.failed === "restore",
          };
    if (
      view?.text !== drawn?.text ||
      view?.deleting !== drawn?.deleting ||
      view?.failed !== drawn?.failed
    ) {
      drawn = view;
      deps.render(view);
    }
    // Another question now: this offer is done with the store.
    if (draft().generation !== generation) leave();
  };
  /** Hidden for good: its tour was left. */
  const leave = (): void => {
    unsubscribe?.();
    unsubscribe = null;
    if (drawn !== null) {
      drawn = null;
      deps.render(null);
    }
  };

  store.dispatch(tourDraftActions.found({ generation, text: deps.text }));
  // Refused: the question moved on while the draft was read. Nothing is
  // held, since no answer of this offer could release the gate again.
  if (!showing()) return NO_ANSWERS;
  const hold = (): void =>
    gate.hold(() => {
      store.dispatch(tourDraftActions.reshown({ generation }));
    }, "refuse");
  hold();
  unsubscribe = store.subscribe(draw);
  draw();

  return {
    restore() {
      if (!showing() || draft().deleting) return;
      if (!deps.current()) {
        leave();
        return;
      }
      // Opened before the work comes back: a smaller file is put back with
      // an edit the gate would refuse, and it would be lost unsaid.
      gate.release();
      let done: { count: number; line: string };
      try {
        done = deps.restore();
      } catch (error) {
        // A part may stand in the tour: nothing goes on from here but a
        // reload, which offers the draft again. Closed again, so no edit
        // is taken until then.
        console.error("The earlier work could not be restored:", error);
        hold();
        try {
          store.dispatch(tourDraftActions.restoreFailed({ generation }));
        } catch (listener) {
          // The status moved, but a listener before this offer's threw, as
          // it may have in the Restore: the reload is still to be offered.
          console.error("A listener of the store failed:", listener);
          draw();
        }
        return;
      }
      store.dispatch(tourDraftActions.restored({ generation }));
      deps.changed(done.count);
      deps.say(done.line);
    },
    justLook() {
      if (!showing() || draft().deleting) return;
      if (!deps.current()) {
        leave();
        return;
      }
      store.dispatch(tourDraftActions.declined({ generation }));
    },
    async deleteIt() {
      if (!showing() || draft().deleting) return;
      if (!deps.current()) {
        leave();
        return;
      }
      store.dispatch(tourDraftActions.deleteStarted({ generation }));
      const ok = await deps.discard();
      // Only this question's gate: another tour may hold it by now.
      if (ok && deps.current() && draft().generation === generation) {
        gate.release();
      }
      store.dispatch(tourDraftActions.deleteEnded({ generation, landed: ok }));
    },
    async reload() {
      const { generation: asked, status } = draft();
      if (asked === generation && status === "broken") await deps.reload();
    },
  };
}
