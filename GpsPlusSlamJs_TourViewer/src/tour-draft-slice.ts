/**
 * The draft question of the open tour, in the store: shared by the phone
 * page (`creator-draft.ts`) and the desktop editor (`editor/draft-offer.ts`),
 * so both render the offer, its "Delete it" progress and the note that an
 * edit waits from the same selectors.
 *
 * What stays outside: the draft's records and photo bytes (the page's side
 * table of the offer), and the edit gate's held actions and their promises
 * (`draft-edit-gate.ts`), which are resources, not state. The gate reports
 * only how many edits wait (`editsWaitingChanged`).
 *
 * Every answer names the question it answers (`generation`): a read, a
 * Restore or a "Delete it" that finishes after the tour was closed or read
 * again changes nothing.
 *
 * @see tour-draft-slice.ts.md
 */
import { createSlice, type PayloadAction } from "@reduxjs/toolkit";

import type { LeftOutCount, LeftOutKind } from "./authoring-draft.js";
import { tourDocumentActions } from "./tour-document.js";

/**
 * - `none`: no draft question (nothing read yet, nothing found, or the
 *   draft was deleted).
 * - `reading`: the open tour's draft is being read.
 * - `offered`: a draft waits for an answer, and its offer shows.
 * - `declined`: put off with "Not now": still undecided, the offer hidden.
 * - `restored`: the draft came back into the tour.
 * - `broken`: Restore broke off, so a part of the draft may stand in the
 *   tour. No answer is taken any more: the page is reloaded.
 *
 * A draft that cannot be kept (no storage, another tab, a refused write)
 * is no state of the question: each page says so in its own words, and a
 * report of it during the read must never turn away a draft the read
 * finds.
 */
type TourDraftStatus =
  "none" | "reading" | "offered" | "declined" | "restored" | "broken";

/** An answer that can fail: Restore broke off, "Delete it" did not land. */
type DraftAnswerFailed = "restore" | "delete";

export interface TourDraftState {
  readonly status: TourDraftStatus;
  /** The question: moves on every read and every end of a question. */
  readonly generation: number;
  /** The offer's words; set exactly while the draft is undecided
   *  (`offered` or `declined`) or `broken`. */
  readonly text: string | null;
  /** "Delete it" runs (only while `offered`). */
  readonly deleting: boolean;
  /** The answer that last failed: the draft is still there, and the
   *  desktop's dialog says so. "restore" exactly while `broken`. */
  readonly failed: DraftAnswerFailed | null;
  /** Edits waiting in the gate for the answer (the gate's count). */
  readonly editsWaiting: number;
  /** What the draft keeps without offering it over this file, beside the
   *  question: no answer of it is about these. */
  readonly kept: readonly KeptChanges[];
}

/** Kept things of one kind, and how far their own deletion is. */
export interface KeptChanges extends LeftOutCount {
  readonly deleting: "no" | "runs" | "failed";
}

export const initialTourDraftState: TourDraftState = {
  status: "none",
  generation: 0,
  text: null,
  deleting: false,
  failed: null,
  editsWaiting: 0,
  kept: [],
};

interface Question {
  readonly generation: number;
}

function undecided(state: TourDraftState): boolean {
  return state.status === "offered" || state.status === "declined";
}

function current(state: TourDraftState, payload: unknown): boolean {
  return (
    typeof payload === "object" &&
    payload !== null &&
    (payload as Question).generation === state.generation
  );
}

/** A new question, or none: every answer of the one before is stale.
 *  `editsWaiting` stays: it is the gate's count, which only the gate
 *  changes. */
function nextQuestion(
  state: { -readonly [K in keyof TourDraftState]: TourDraftState[K] },
  status: "none" | "reading",
): void {
  state.generation += 1;
  state.status = status;
  state.text = null;
  state.deleting = false;
  state.failed = null;
  state.kept = [];
}

const tourDraftSlice = createSlice({
  name: "tourDraft",
  initialState: initialTourDraftState,
  reducers: {
    /** The open tour's draft is read from now on: a new question. */
    readStarted(state) {
      nextQuestion(state, "reading");
    },
    /** The question ends without a tour closing (a page's teardown). */
    questionEnded(state) {
      nextQuestion(state, "none");
    },
    /** The read found a draft to offer, in these words. */
    found(state, action: PayloadAction<Question & { readonly text: string }>) {
      if (!current(state, action.payload) || state.status !== "reading") {
        return;
      }
      if (typeof action.payload.text !== "string") return;
      state.status = "offered";
      state.text = action.payload.text;
    },
    /** The read found nothing to offer, or could not read. */
    noneFound(state, action: PayloadAction<Question>) {
      if (!current(state, action.payload) || state.status !== "reading") {
        return;
      }
      state.status = "none";
    },
    /** Restore: the draft is the tour's now. Not while "Delete it" runs. */
    restored(state, action: PayloadAction<Question>) {
      if (!current(state, action.payload) || !undecided(state)) return;
      if (state.deleting) return;
      state.status = "restored";
      state.text = null;
      state.failed = null;
    },
    /** Restore broke off: the end of the question. The draft is offered
     *  again by the next open. */
    restoreFailed(state, action: PayloadAction<Question>) {
      if (!current(state, action.payload) || state.status !== "offered") {
        return;
      }
      if (state.deleting) return;
      state.status = "broken";
      state.failed = "restore";
    },
    /** "Not now": undecided still, the offer hidden. */
    declined(state, action: PayloadAction<Question>) {
      if (!current(state, action.payload) || state.status !== "offered") {
        return;
      }
      if (state.deleting) return;
      state.status = "declined";
      state.failed = null;
    },
    /** The offer shows again (a put-off draft asked about once more). */
    reshown(state, action: PayloadAction<Question>) {
      if (!current(state, action.payload) || state.status !== "declined") {
        return;
      }
      state.status = "offered";
    },
    /** "Delete it" starts: every answer is off until it ends. */
    deleteStarted(state, action: PayloadAction<Question>) {
      if (!current(state, action.payload) || state.status !== "offered") {
        return;
      }
      state.deleting = true;
      state.failed = null;
    },
    /** "Delete it" ended: landed, the draft is gone; not, it still waits. */
    deleteEnded(
      state,
      action: PayloadAction<Question & { readonly landed: boolean }>,
    ) {
      if (!current(state, action.payload) || !state.deleting) return;
      state.deleting = false;
      if (action.payload.landed !== true) {
        state.failed = "delete";
        return;
      }
      state.status = "none";
      state.text = null;
    },
    /** What the draft keeps, counted anew: after the read, and once the
     *  creator changed one of the items here. */
    keptCounted(
      state,
      action: PayloadAction<{ readonly kept: readonly LeftOutCount[] }>,
    ) {
      const was = new Map(state.kept.map((k) => [k.kind, k.deleting]));
      state.kept = action.payload.kept.map(({ kind, count }) => ({
        kind,
        count,
        deleting: was.get(kind) ?? "no",
      }));
    },
    /** The deletion of the kept things of one kind starts, and ends: landed,
     *  they are gone; not, they are still there and it can be tried again. */
    keptDeleteStarted(
      state,
      action: PayloadAction<Question & { readonly kind: LeftOutKind }>,
    ) {
      if (!current(state, action.payload)) return;
      const kept = state.kept.find((k) => k.kind === action.payload.kind);
      if (kept !== undefined) kept.deleting = "runs";
    },
    keptDeleteEnded(
      state,
      action: PayloadAction<
        Question & { readonly kind: LeftOutKind; readonly landed: boolean }
      >,
    ) {
      if (!current(state, action.payload)) return;
      const { kind, landed } = action.payload;
      const kept = state.kept.find((k) => k.kind === kind);
      if (kept?.deleting !== "runs") return;
      if (landed) state.kept = state.kept.filter((k) => k !== kept);
      else kept.deleting = "failed";
    },
    /** The gate's count of waiting edits. A first one asks a put-off
     *  draft again: the offer shows. */
    editsWaitingChanged(
      state,
      action: PayloadAction<{ readonly count: number }>,
    ) {
      const count = action.payload?.count;
      if (typeof count !== "number" || !Number.isInteger(count) || count < 0) {
        return;
      }
      state.editsWaiting = count;
      if (count > 0 && state.status === "declined") state.status = "offered";
    },
  },
  extraReducers: (builder) => {
    // No tour, no question.
    builder.addCase(tourDocumentActions.closed, (state) => {
      nextQuestion(state, "none");
    });
  },
});

export const tourDraftReducer = tourDraftSlice.reducer;
export const tourDraftActions = tourDraftSlice.actions;

interface WithTourDraft {
  readonly tourDraft: TourDraftState;
}

export function selectTourDraft(state: WithTourDraft): TourDraftState {
  return state.tourDraft;
}

/** Whether the draft waits for an answer (offered, or put off). */
export function selectDraftUndecided(state: WithTourDraft): boolean {
  return undecided(state.tourDraft);
}

/** What the offer shows, or null while it is hidden: its words, whether
 *  an edit waits for the answer (the phone's), whether "Delete it" runs,
 *  and which answer failed last ("restore": none is taken any more). */
export interface DraftOfferShown {
  readonly text: string;
  readonly waits: boolean;
  readonly deleting: boolean;
  readonly failed: DraftAnswerFailed | null;
}

export function selectDraftOffer(state: WithTourDraft): DraftOfferShown | null {
  const draft = state.tourDraft;
  const shows = draft.status === "offered" || draft.status === "broken";
  if (!shows || draft.text === null) return null;
  return {
    text: draft.text,
    waits: draft.editsWaiting > 0,
    deleting: draft.deleting,
    failed: draft.failed,
  };
}

/** What the draft keeps without offering it, by its kind. */
export function selectKeptChanges(
  state: WithTourDraft,
): readonly KeptChanges[] {
  return state.tourDraft.kept;
}

/** Whether an edit waits for a draft still being read (the page says
 *  so: `DRAFT_BEING_READ`). */
export function selectEditWaitsForRead(state: WithTourDraft): boolean {
  const draft = state.tourDraft;
  return draft.status === "reading" && draft.editsWaiting > 0;
}
