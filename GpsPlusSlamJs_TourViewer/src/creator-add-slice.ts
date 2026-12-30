/**
 * The creator's "Add" in AR in the page's store: whether its list is open,
 * and whether a file is being chosen or read for a new item. Every reader
 * (the button, the list) reads it here.
 *
 * Not recorded: no `creatorAdd/*` action is among the page's persisted
 * prefixes (`tour-viewer-session.ts`).
 *
 * @see creator-add-slice.ts.md
 */
import { createSlice, isAnyOf, type PayloadAction } from "@reduxjs/toolkit";

import { creatorSelectionActions } from "./creator-selection-slice.js";
import type { FileAddKind } from "./kinds/edit-kinds.js";
import { tourDocumentActions } from "./tour-document.js";

/** What was typed for a short text: its words and its description. */
export interface TypedText {
  readonly text: string;
  readonly about: string;
}

/** `opening`: "Add" was pressed and the list's code is on its way. */
export type CreatorAddList = "closed" | "opening" | "open";

export interface CreatorAddState {
  readonly list: CreatorAddList;
  /** The kind whose files the open list shows; null: it shows the kinds. */
  readonly filesOf: FileAddKind | null;
  /** A file that was chosen is being read into the tour. */
  readonly reading: boolean;
  /** Texts whose item waited for the draft question and was not made, for the
   *  next forms: the first one dropped first. */
  readonly unmade: readonly TypedText[];
}

const initialCreatorAddState: CreatorAddState = {
  list: "closed",
  filesOf: null,
  reading: false,
  unmade: [],
};

function closed(state: {
  list: CreatorAddList;
  filesOf: FileAddKind | null;
}): void {
  state.list = "closed";
  state.filesOf = null;
}

const creatorAddSlice = createSlice({
  name: "creatorAdd",
  initialState: initialCreatorAddState,
  reducers: {
    /** "Add" was pressed: the list comes once its code is there. */
    listOpening(state) {
      if (state.list === "closed") state.list = "opening";
    },
    /** The code is there; nothing for a list given up meanwhile. */
    listOpened(state) {
      if (state.list === "opening") state.list = "open";
    },
    listClosed: closed,
    /** The open list goes on to the files for `kind`, or back (null). */
    filesShown(state, action: PayloadAction<{ kind: FileAddKind | null }>) {
      if (state.list === "open") state.filesOf = action.payload.kind;
    },
    fileReading(state) {
      state.reading = true;
    },
    fileRead(state) {
      state.reading = false;
    },
    textNotMade(state, action: PayloadAction<TypedText>) {
      state.unmade.push(action.payload);
    },
    /** The first of `unmade` is in the form again. */
    textGivenBack(state) {
      state.unmade.shift();
    },
  },
  extraReducers: (builder) => {
    // One sheet at a time: a tap on an item, or on nothing, leaves the list.
    builder.addCase(creatorSelectionActions.selected, closed);
    // Words written for one tour have no place in the next one's form.
    builder.addMatcher(
      isAnyOf(tourDocumentActions.opened, tourDocumentActions.closed),
      (state) => {
        state.unmade = [];
      },
    );
  },
});

export const creatorAddReducer = creatorAddSlice.reducer;
export const creatorAddActions = creatorAddSlice.actions;

export function selectCreatorAddList(root: {
  readonly creatorAdd: CreatorAddState;
}): CreatorAddList {
  return root.creatorAdd.list;
}
