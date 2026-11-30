/**
 * The open tour's status in the page's store: whether an open is running,
 * whether a tour is open, whether its `tour.json` was read, and what the
 * creator's panel calls it. `archive-open.ts` is the one writer; the
 * placement, the finish, the readout, the AR entry, the visitor's stations
 * and step 4's scan-to-open read it through the selectors below.
 *
 * Never saved and not recorded: no `viewerSession/*` action is among the
 * page's persisted prefixes (`tour-viewer-session.ts`).
 *
 * @see viewer-session-slice.ts.md
 */

import { createSlice, type PayloadAction } from "@reduxjs/toolkit";

/** The open tour's `tour.json`: still being read, read (or absent), or
 *  unreadable. "settled" with no tour open: nothing to wait for. */
export type ManifestStatus = "pending" | "settled" | "broken";

export interface ViewerSessionState {
  /** An open is between its start and its outcome. Kept apart from
   *  `status`: an open closes the tour before it while it runs. */
  readonly opening: boolean;
  readonly status: "none" | "open";
  readonly manifest: ManifestStatus;
  /** What the creator's panel calls the open tour; null with none (an
   *  open always names it). */
  readonly label: string | null;
}

const noTour: ViewerSessionState = {
  opening: false,
  status: "none",
  manifest: "settled",
  label: null,
};

const viewerSessionSlice = createSlice({
  name: "viewerSession",
  initialState: noTour,
  reducers: {
    /** An open started (after the leave question, before any await). */
    opening(state) {
      state.opening = true;
    },
    /** The running open holds its session: the tour is open and its
     *  manifest pending, before the first placement trigger reads it. */
    opened(state, action: PayloadAction<{ label: string | null }>) {
      if (!state.opening) return;
      state.opening = false;
      state.status = "open";
      state.manifest = "pending";
      state.label = action.payload.label;
    },
    /** The running open failed: no tour (its teardown already closed the
     *  one before). */
    failed(state) {
      state.opening = false;
    },
    /** The open tour's `tour.json` was read (or there is none). */
    settled(state) {
      if (state.status === "open" && state.manifest === "pending") {
        state.manifest = "settled";
      }
    },
    /** The open tour's `tour.json` could not be read: the finish refuses
     *  to overwrite what it could not read. */
    broken(state) {
      if (state.status === "open" && state.manifest === "pending") {
        state.manifest = "broken";
      }
    },
    /** The tour closed (or there was none): an open still running keeps
     *  running. */
    tourClosed(state) {
      if (
        state.status === "none" &&
        state.manifest === "settled" &&
        state.label === null
      ) {
        return state;
      }
      return { ...noTour, opening: state.opening };
    },
  },
});

export const viewerSessionReducer = viewerSessionSlice.reducer;
export const viewerSessionActions = viewerSessionSlice.actions;

interface WithViewerSession {
  readonly viewerSession: ViewerSessionState;
}

export function selectManifestStatus(state: WithViewerSession): ManifestStatus {
  return state.viewerSession.manifest;
}

export function selectTourLabel(state: WithViewerSession): string | null {
  return state.viewerSession.label;
}

/** An open is running: step 4's scan-to-open starts none meanwhile. */
export function selectIsOpening(state: WithViewerSession): boolean {
  return state.viewerSession.opening;
}

/** A tour is open, or one is being opened: the start page's tour line. */
export function selectTourOpenOrOpening(state: WithViewerSession): boolean {
  return state.viewerSession.opening || state.viewerSession.status === "open";
}

/** A tour is open and its `tour.json` was read. */
export function selectSettledTourOpen(state: WithViewerSession): boolean {
  return (
    state.viewerSession.status === "open" &&
    state.viewerSession.manifest === "settled"
  );
}
