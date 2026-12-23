/**
 * The edit gate of a page's draft question: while a draft of the open tour
 * is undecided (offered, or put off with "Not now"), every edit of the
 * tour document waits for the creator's answer instead of landing on top
 * of the draft. The page asks at the first waiting edit. "Delete it" lets
 * the waiting edits through after its own change; Restore and a put-off
 * drop them (a waiting edit was built from the document before the draft
 * came back, so replaying it after a Restore would write its old values
 * over the draft's).
 *
 * @see draft-edit-gate.ts.md
 */
import type { Middleware, UnknownAction } from "@reduxjs/toolkit";
import { isAnyOf } from "@reduxjs/toolkit";

import {
  tourDocumentActions,
  tourDocumentReducer,
  type TourDocumentState,
} from "./tour-document.js";
import {
  selectDraftUndecided,
  selectTourDraft,
  tourDraftActions,
  type TourDraftState,
} from "./tour-draft-slice.js";

/** The question's words when an edit waits for it: said after the
 *  offer's own, on both pages. */
export const DRAFT_EDIT_WAITS =
  "Your change waits for this choice. Delete it: the earlier work goes, and your change is applied. Restore: the earlier work comes back, without your change. Not now: your change is cancelled.";

/** The same in AR, where the offer is out of sight (a tour a scan opened
 *  while AR runs: the start of AR asks first otherwise). */
export const DRAFT_EDIT_WAITS_IN_AR =
  "Your change waits: unsaved work for this tour is on this device. Leave AR to choose - Delete it applies your change, Restore brings the earlier work back and drops what you made in AR.";

/** Said after "Not now" dropped a waiting edit. */
export const DRAFT_EDIT_NOT_APPLIED = "Your change was not applied.";

/** Said after Restore, when an edit waited: it was dropped. */
export const DRAFT_EDIT_MAKE_AGAIN =
  "Your last change was not applied - make it again.";

/** `DRAFT_EDIT_MAKE_AGAIN` for `dropped` edits (more than one: plural). */
export function draftEditsMakeAgain(dropped: number): string {
  return dropped > 1
    ? "Your last changes were not applied - make them again."
    : DRAFT_EDIT_MAKE_AGAIN;
}

/** "Delete it"'s label while it runs, on both pages. */
export const DRAFT_DELETING = "Deleting...";

/** Said while an edit waits for a draft still being read. */
export const DRAFT_BEING_READ = "Reading saved work for this tour...";

/** Said in AR for a change that is refused, not held, while the draft is
 *  undecided (the offer is out of sight there). */
export const DRAFT_DECIDE_BEFORE_EDIT =
  "Unsaved work for this tour is on this device. Leave AR and choose Restore or Delete it first, then make this change.";

/** Said on the desktop for a change that would write over an earlier one
 *  that waits: the page still shows the value as it was before it. */
export const DRAFT_ANSWER_FIRST =
  "An earlier change of the same thing waits for your choice about the earlier work. Choose Restore or Delete it first, then make this change.";

/** Why a change that must not wait is refused now, in AR's words, or null
 *  when it may be made: a change built from the whole item as it stands
 *  would, let through later, write over an earlier one that waited. */
export function refusedByDraft(store: {
  readonly draftGate: Pick<DraftEditGate, "holding">;
  readonly getState: () => { readonly tourDraft: TourDraftState };
}): string | null {
  if (!store.draftGate.holding()) return null;
  const state = store.getState();
  if (selectTourDraft(state).deleting) {
    return `${DRAFT_DELETING} Try again in a moment.`;
  }
  return selectDraftUndecided(state)
    ? DRAFT_DECIDE_BEFORE_EDIT
    : `${DRAFT_BEING_READ} Try again in a moment.`;
}

/** What a held edit's dispatch returns instead of the action. */
export interface HeldEdit {
  readonly kind: "held";
  /** Resolved once the answer let the edit through, with the root state
   *  just before its own dispatch; null when it was dropped (Restore, the
   *  question put off, the tour closed or another opened). */
  readonly landed: Promise<{ readonly before: unknown } | null>;
}

export function isHeldEdit(value: unknown): value is HeldEdit {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { kind?: unknown }).kind === "held" &&
    (value as { landed?: unknown }).landed instanceof Promise
  );
}

export interface DraftEditGate {
  /** The store's middleware; installed before the document's listeners,
   *  so a held edit reaches neither the reducer nor the draft. */
  readonly middleware: Middleware;
  /** Edits wait from now on. `ask` runs at the first edit that waits
   *  (again after each `drop`), inside that dispatch, after the count
   *  of waiting edits reached the store: it shows the question and must
   *  not dispatch an edit of the document. */
  hold(ask: () => void): void;
  /** Holding stops, and the waiting edits are dispatched in the order
   *  they were made ("Delete it"), each taken off as it lands: the last of
   *  `steps` stays the same tour all the while. Their number. */
  release(): number;
  /** The waiting edits are dropped, none applied (Restore, "Not now");
   *  still holding, so the next edit asks again. Their number. */
  drop(): number;
  /** Whether edits wait (a draft is undecided). */
  holding(): boolean;
  /** Whether an edit is waiting for the answer now. */
  waiting(): boolean;
  /** `document`, then how it stands after each edit that waits, in their
   *  order: the last one is what the next edit has to be worked out from,
   *  since it lands after them all. The same states until either changes. */
  steps(
    document: TourDocumentState,
  ): readonly [TourDocumentState, ...TourDocumentState[]];
}

/** `document` with every edit that waits made: what the next edit is worked
 *  out from, and what the desktop's inspector shows. The same state until
 *  either changes. */
export function withWaiting(
  gate: Pick<DraftEditGate, "steps">,
  document: TourDocumentState,
): TourDocumentState {
  return gate.steps(document).at(-1) ?? document;
}

/** The document's actions that do NOT wait, each for its reason; every
 *  other `tourDocument/*` action does (a denylist, so an action added
 *  later waits by default; `draft-edit-gate.test.ts` fails on one nobody
 *  classified). */
export const DRAFT_GATE_PASSES: ReadonlySet<string> = new Set(
  [
    // A tour opened or closed: they end the question.
    tourDocumentActions.opened,
    tourDocumentActions.closed,
    // The answer's own change.
    tourDocumentActions.restored,
    // Nothing of this open is in the history while the draft is
    // undecided, so these change nothing then (pinned in the suite).
    tourDocumentActions.undone,
    tourDocumentActions.redone,
    // The file's save: what it writes is the document, never the draft.
    tourDocumentActions.saveStarted,
    tourDocumentActions.saved,
    tourDocumentActions.saveEnded,
    tourDocumentActions.saveClaimed,
    tourDocumentActions.saveReleased,
    tourDocumentActions.saveProgressed,
    tourDocumentActions.saveQueued,
    tourDocumentActions.saveBuilt,
    tourDocumentActions.saveDelivered,
    tourDocumentActions.saveLimited,
    tourDocumentActions.finishWaitsChanged,
    // A switch of the page's next placement, not work.
    tourDocumentActions.newStationArmed,
    // Files listed before the edit that names them; their bytes are this
    // page's own files, which "Delete it" keeps (`editor-draft.ts`).
    tourDocumentActions.assetsAdded,
    // The codes and their levels: not gated, their record re-states the
    // waiting draft's (`creator-draft.ts`).
    tourDocumentActions.codeTaken,
    tourDocumentActions.codeTakenFromDraft,
    tourDocumentActions.codeLetGo,
    tourDocumentActions.codeMeasurementDropped,
    tourDocumentActions.codeSaved,
    tourDocumentActions.codesRestored,
    tourDocumentActions.codesFinished,
    tourDocumentActions.handReleased,
    tourDocumentActions.codesForgotten,
    tourDocumentActions.levelsArrived,
    tourDocumentActions.levelsUnreadable,
    tourDocumentActions.levelsCleared,
    tourDocumentActions.levelsParsed,
  ].map((a) => a.type),
);

const DOCUMENT_PREFIX = "tourDocument/";

/** Whether `action` waits while a draft is undecided: a document action
 *  not named in `DRAFT_GATE_PASSES`. */
export function waitsForTheDraft(action: unknown): action is UnknownAction {
  if (typeof action !== "object" || action === null) return false;
  const type = (action as { type?: unknown }).type;
  return (
    typeof type === "string" &&
    type.startsWith(DOCUMENT_PREFIX) &&
    !DRAFT_GATE_PASSES.has(type)
  );
}

/** A tour opened or closed: the question of the tour before goes. */
const endsQuestion = isAnyOf(
  tourDocumentActions.opened,
  tourDocumentActions.closed,
);

interface Waiting {
  readonly action: UnknownAction;
  readonly settle: (landed: { readonly before: unknown } | null) => void;
}

export function createDraftEditGate(): DraftEditGate {
  let ask: (() => void) | null = null;
  let waiting: readonly Waiting[] = [];
  /** `steps` of the last document asked about. */
  let ahead: {
    readonly of: readonly Waiting[];
    readonly steps: readonly [TourDocumentState, ...TourDocumentState[]];
  } | null = null;
  let dispatchOne: ((action: UnknownAction) => unknown) | null = null;
  let stateNow: (() => unknown) | null = null;

  /** The count in the store's draft question (`tourDraft`): the pages
   *  say an edit waits from there. The held actions and their promises
   *  stay here - resources, not state. */
  function report(count = waiting.length): void {
    dispatchOne?.(tourDraftActions.editsWaitingChanged({ count }));
  }

  function dropAll(): number {
    const dropped = waiting;
    waiting = [];
    for (const w of dropped) w.settle(null);
    if (dropped.length > 0) report();
    return dropped.length;
  }

  const middleware: Middleware = (api) => {
    dispatchOne = (action) => api.dispatch(action);
    stateNow = () => api.getState();
    return (next) => (action) => {
      if (endsQuestion(action)) {
        ask = null;
        dropAll();
        return next(action);
      }
      if (ask === null || !waitsForTheDraft(action)) return next(action);
      let settle: Waiting["settle"] = () => undefined;
      const landed = new Promise<{ readonly before: unknown } | null>(
        (resolve) => {
          settle = resolve;
        },
      );
      const first = waiting.length === 0;
      waiting = [...waiting, { action, settle }];
      report();
      if (first) ask();
      const held: HeldEdit = { kind: "held", landed };
      return held;
    };
  };

  return {
    middleware,
    hold(asking) {
      ask = asking;
    },
    release() {
      ask = null;
      const replay = waiting;
      if (replay.length > 0) report(0);
      for (const [i, w] of replay.entries()) {
        const before = stateNow?.();
        waiting = replay.slice(i + 1);
        dispatchOne?.(w.action);
        w.settle({ before });
      }
      return replay.length;
    },
    drop: dropAll,
    holding: () => ask !== null,
    waiting: () => waiting.length > 0,
    steps(document) {
      if (ahead?.of !== waiting || ahead.steps[0] !== document) {
        let last = document;
        ahead = {
          of: waiting,
          steps: [
            document,
            ...waiting.map((w) => (last = tourDocumentReducer(last, w.action))),
          ],
        };
      }
      return ahead.steps;
    },
  };
}
