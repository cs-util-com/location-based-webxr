/**
 * The creator's AR selection in the page's store: what a tap in AR picked
 * (an item's id, or `station:<id>` for a station, the editor's selection
 * format as `buildInspector` takes it), whether the sheet about it is
 * open, and which items an action runs on. Every reader (the object list, the previews, the ring on the
 * selected object, the place buttons) reads it here, so each sees the
 * newest value.
 *
 * Not recorded: no `creatorSelection/*` action is among the page's
 * persisted prefixes (`tour-viewer-session.ts`), so a troubleshooting
 * recording's action log holds the tour's changes, not the taps that
 * picked an object.
 *
 * @see creator-selection-slice.ts.md
 */

import { createSlice, type PayloadAction } from "@reduxjs/toolkit";

import { STATION_PREFIX } from "./station-key.js";
import {
  documentObjects,
  tourDocumentActions,
  type TourDocumentState,
} from "./tour-document.js";

/** `opening`: "Edit" was pressed and the sheet's code is on its way. */
export type CreatorSheet = "closed" | "opening" | "open";

/** One action that runs on an item, with what its card says meanwhile. */
interface BusyAction {
  /** Tells apart the actions of one item. */
  readonly key: number;
  readonly id: string;
  readonly label: string;
}

export interface CreatorSelectionState {
  /** The selected item's id, `station:<id>`, or null for none. */
  readonly selected: string | null;
  /** The sheet about the selection; never open without one. */
  readonly sheet: CreatorSheet;
  /** What runs now, the newest last. Two of one item can overlap: an edit
   *  is made while the one before is still being backed up. */
  readonly busy: readonly BusyAction[];
}

const initialCreatorSelectionState: CreatorSelectionState = {
  selected: null,
  sheet: "closed",
  busy: [],
};

const creatorSelectionSlice = createSlice({
  name: "creatorSelection",
  initialState: initialCreatorSelectionState,
  reducers: {
    /** A tap selected `id`, or cleared the selection (null), which closes
     *  the sheet. */
    selected(state, action: PayloadAction<{ readonly id: string | null }>) {
      const { id } = action.payload;
      state.selected = id;
      if (id === null) state.sheet = "closed";
    },
    /** "Edit" was pressed: the sheet comes once its code is there. Nothing
     *  without a selection, nor for a sheet that is open. */
    sheetOpening(state) {
      if (state.selected !== null && state.sheet === "closed") {
        state.sheet = "opening";
      }
    },
    /** The code is there; nothing for a sheet given up meanwhile. */
    sheetOpened(state) {
      if (state.sheet === "opening") state.sheet = "open";
    },
    sheetClosed(state) {
      state.sheet = "closed";
    },
    busyStarted(state, action: PayloadAction<BusyAction>) {
      state.busy.push(action.payload);
    },
    busyEnded(state, action: PayloadAction<{ readonly key: number }>) {
      state.busy = state.busy.filter((b) => b.key !== action.payload.key);
    },
    /** The tour closed or the visit ended: nothing waits for them. */
    busyCleared(state) {
      if (state.busy.length > 0) state.busy = [];
    },
  },
  extraReducers: (builder) => {
    // A Finish refuses every edit, and its progress, failure and retry
    // stand in the panel that the open sheet covers.
    builder.addCase(tourDocumentActions.saveClaimed, (state) => {
      state.sheet = "closed";
    });
  },
});

export const creatorSelectionReducer = creatorSelectionSlice.reducer;
export const creatorSelectionActions = creatorSelectionSlice.actions;

interface SelectionRoot {
  readonly creatorSelection: CreatorSelectionState;
  readonly tourDocument: TourDocumentState;
}

/** Whether the document holds what `selection` names. */
function holds(document: TourDocumentState, selection: string): boolean {
  if (selection.startsWith(STATION_PREFIX)) {
    const id = selection.slice(STATION_PREFIX.length);
    return document.stations.some((s) => s.id === id);
  }
  return documentObjects(document).some((o) => o.object.id === selection);
}

/** The selection as the readers take it: null for none, and for one the
 *  document no longer holds (deleted, or another tour opened). */
export function selectCreatorSelected(root: SelectionRoot): string | null {
  const { selected } = root.creatorSelection;
  if (selected === null || !holds(root.tourDocument, selected)) return null;
  return selected;
}

/** The selection as held, whether the document still has it or not: for
 *  a reader that drops a stale one. */
export function selectCreatorSelectionHeld(root: {
  readonly creatorSelection: CreatorSelectionState;
}): string | null {
  return root.creatorSelection.selected;
}

/** The sheet about the selection: closed whenever nothing is selected. */
export function selectCreatorSheet(root: SelectionRoot): CreatorSheet {
  return selectCreatorSelected(root) === null
    ? "closed"
    : root.creatorSelection.sheet;
}

/** What each busy item's card says: its newest action's label. An item
 *  stays in it until all of its actions ended. */
export function selectCreatorBusy(root: {
  readonly creatorSelection: CreatorSelectionState;
}): ReadonlyMap<string, string> {
  return new Map(
    root.creatorSelection.busy.map(({ id, label }) => [id, label]),
  );
}
