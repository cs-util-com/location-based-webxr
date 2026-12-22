/**
 * The creator's AR selection in the page's store: what a tap in AR picked
 * (an item's id, or `station:<id>` for a station, the editor's selection
 * format as `buildInspector` takes it) and whether the sheet about it is
 * open. Every reader (the object list, the previews, the ring on the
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

import { documentObjects, type TourDocumentState } from "./tour-document.js";

/** The editor's prefix of a station's selection (its `STATION_PREFIX`,
 *  which the import fences keep a top-level module from reaching). */
const STATION = "station:";

export interface CreatorSelectionState {
  /** The selected item's id, `station:<id>`, or null for none. */
  readonly selected: string | null;
  /** The sheet about the selection; never open without one. */
  readonly sheet: "closed" | "open";
}

const initialCreatorSelectionState: CreatorSelectionState = {
  selected: null,
  sheet: "closed",
};

const creatorSelectionSlice = createSlice({
  name: "creatorSelection",
  initialState: initialCreatorSelectionState,
  reducers: {
    /** A tap selected `id`, or cleared the selection (null), which closes
     *  the sheet. */
    selected(state, action: PayloadAction<{ readonly id: string | null }>) {
      const { id } = action.payload;
      return id === null
        ? { selected: null, sheet: "closed" as const }
        : { selected: id, sheet: state.sheet };
    },
    /** The sheet opens on the selection; nothing with none. */
    sheetOpened(state) {
      if (state.selected !== null) state.sheet = "open";
    },
    sheetClosed(state) {
      state.sheet = "closed";
    },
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
  if (selection.startsWith(STATION)) {
    const id = selection.slice(STATION.length);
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
export function selectCreatorSheet(root: SelectionRoot): "closed" | "open" {
  return selectCreatorSelected(root) === null
    ? "closed"
    : root.creatorSelection.sheet;
}
