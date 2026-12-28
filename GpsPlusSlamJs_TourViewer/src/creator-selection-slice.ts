/**
 * The creator's AR selection in the page's store: what a tap in AR picked
 * (an item's id, or `station:<id>` for a station, the editor's selection
 * format as `buildInspector` takes it), whether the sheet about it is
 * open, what the fingers do with the item, and which items an action runs
 * on. Every reader (the object list, the sheet, the fingers' layer, the
 * previews, the ring on the selected object, the station's line and ring,
 * the place buttons) reads it here, so each sees the newest value.
 *
 * Not recorded: no `creatorSelection/*` action is among the page's
 * persisted prefixes (`tour-viewer-session.ts`), so a troubleshooting
 * recording's action log holds the tour's changes, not the taps that
 * picked an object.
 *
 * @see creator-selection-slice.ts.md
 */

import { createSlice, type PayloadAction } from "@reduxjs/toolkit";

import { STATION_PREFIX, stationKey } from "./station-key.js";
import { documentObjects, type TourDocumentState } from "./tour-document.js";

/** `opening`: "Edit" was pressed and the sheet's code is on its way. */
export type CreatorSheet = "closed" | "opening" | "open";

/** What one gesture changes of an item. */
export type FingerEdit = "move" | "turn" | "size" | "lift";

/** The fingers on the selected item (`ar-edit/ar-gesture-layer.ts`). */
export interface CreatorFingers {
  /** Their layer is over the scene: a finger anywhere edits the item. */
  readonly ready: boolean;
  /** A finger changes the item now; never without `ready`. */
  readonly held: boolean;
  /** The gestures that changed an item since the page was loaded: no hint
   *  is needed for them any more. */
  readonly used: readonly FingerEdit[];
}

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
  /** The radius a finger tries on the open sheet's station (m), not written
   *  yet; null for none. */
  readonly triedRadiusM: number | null;
  readonly fingers: CreatorFingers;
}

const initialCreatorSelectionState: CreatorSelectionState = {
  selected: null,
  sheet: "closed",
  busy: [],
  triedRadiusM: null,
  fingers: { ready: false, held: false, used: [] },
};

/** The layer goes, and with it what a finger held. */
function fingersGone(state: {
  fingers: { ready: boolean; held: boolean };
}): void {
  state.fingers.ready = false;
  state.fingers.held = false;
}

const creatorSelectionSlice = createSlice({
  name: "creatorSelection",
  initialState: initialCreatorSelectionState,
  reducers: {
    /** A tap selected `id`, or cleared the selection (null), which closes
     *  the sheet. A sheet still on its way was asked for by the item before,
     *  so another item's tap closes it too; an open one follows. */
    selected(state, action: PayloadAction<{ readonly id: string | null }>) {
      const { id } = action.payload;
      const another = id !== state.selected;
      if (id === null || (state.sheet === "opening" && another)) {
        state.sheet = "closed";
      }
      if (another) {
        state.triedRadiusM = null;
        fingersGone(state);
      }
      state.selected = id;
    },
    /** "Edit" was pressed: the sheet comes once its code is there. Nothing
     *  without a selection, nor for a sheet that is open. */
    sheetOpening(state) {
      if (state.selected !== null && state.sheet === "closed") {
        state.sheet = "opening";
        fingersGone(state);
      }
    },
    /** The code is there; nothing for a sheet given up meanwhile. */
    sheetOpened(state) {
      if (state.sheet === "opening") state.sheet = "open";
    },
    /** The sheet is closed, or did not come. An item stays selected: its
     *  card stands there again. A station has no card, so it is let go. */
    sheetClosed(state) {
      state.sheet = "closed";
      state.triedRadiusM = null;
      if (state.selected?.startsWith(STATION_PREFIX) === true) {
        state.selected = null;
      }
    },
    /** A finger tries `radiusM` on the station the open sheet is about;
     *  null: it is let go, written or not. */
    radiusPreviewed(
      state,
      action: PayloadAction<{
        readonly stationId: string;
        readonly radiusM: number | null;
      }>,
    ) {
      const { stationId, radiusM } = action.payload;
      const shown =
        state.sheet === "open" && state.selected === stationKey(stationId);
      if (shown || radiusM === null) state.triedRadiusM = radiusM;
    },
    /** The fingers' layer shows over the scene, or went. Only for a
     *  selected item, never for a station or beside the sheet. */
    fingersReady(state, action: PayloadAction<{ readonly ready: boolean }>) {
      const { selected, sheet } = state;
      if (!action.payload.ready) fingersGone(state);
      else if (
        selected !== null &&
        !selected.startsWith(STATION_PREFIX) &&
        sheet === "closed"
      ) {
        state.fingers.ready = true;
      }
    },
    /** A finger began to change the item, or let it go. */
    itemHeld(state, action: PayloadAction<{ readonly held: boolean }>) {
      state.fingers.held = action.payload.held && state.fingers.ready;
    },
    /** A gesture changed an item. */
    gestureUsed(state, action: PayloadAction<{ readonly kind: FingerEdit }>) {
      const { kind } = action.payload;
      if (!state.fingers.used.includes(kind)) state.fingers.used.push(kind);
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

/** The sheet about a station, as the station's line and its ring follow
 *  it. */
export interface CreatorStationSheet {
  /** The station's id. */
  readonly id: string;
  readonly sheet: "opening" | "open";
  /** The radius being tried on it (m); null: the station's own. */
  readonly radiusM: number | null;
}

/** The sheet about a station; null while it is closed or about an item. */
export function selectCreatorStationSheet(
  root: SelectionRoot,
): CreatorStationSheet | null {
  const { selected, sheet, triedRadiusM } = root.creatorSelection;
  if (
    sheet === "closed" ||
    selected?.startsWith(STATION_PREFIX) !== true ||
    !holds(root.tourDocument, selected)
  ) {
    return null;
  }
  return {
    id: selected.slice(STATION_PREFIX.length),
    sheet,
    radiusM: triedRadiusM,
  };
}

/** What the fingers do with the selected item. */
export function selectCreatorFingers(root: {
  readonly creatorSelection: CreatorSelectionState;
}): CreatorFingers {
  return root.creatorSelection.fingers;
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
