/**
 * What the skeleton page knows of the characters of this device, and the
 * description of the one that is about to be made.
 *
 * Sidecar: `characters-slice.ts.md`.
 */

import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { CharacterRecord } from "../../characters/character-record";

export interface CharactersState {
  /** Newest first; `null` until the device was asked. */
  readonly entries: readonly CharacterRecord[] | null;
  /** Why they cannot be read, in words; else empty. */
  readonly trouble: string;
  /** Deleted on this page. As long as that can be taken back they are still
   *  there; an id never comes again, so it stays here afterwards. */
  readonly leaving: readonly string[];
  /** Saved since the page was opened. */
  readonly made: readonly string[];
  readonly description: string;
}

const start: CharactersState = {
  ...{ entries: null, trouble: "", leaving: [], made: [], description: "" },
};
const without = (all: readonly string[], id: string): string[] =>
  all.filter((other) => other !== id);

const slice = createSlice({
  name: "characters",
  initialState: start,
  reducers: {
    listed: (
      state,
      { payload }: PayloadAction<readonly CharacterRecord[]>,
    ) => ({ ...state, entries: payload, trouble: "" }),
    notListed: (state, { payload }: PayloadAction<string>) => ({
      ...state,
      trouble: payload,
    }),
    saved: (state, { payload }: PayloadAction<string>) => ({
      ...state,
      made: [...state.made, payload],
    }),
    renamed: (state, { payload }: PayloadAction<CharacterRecord>) => ({
      ...state,
      entries:
        state.entries?.map((one) =>
          one.libraryId === payload.libraryId ? payload : one,
        ) ?? null,
    }),
    removalAsked: (state, { payload }: PayloadAction<string>) => ({
      ...state,
      leaving: [...state.leaving, payload],
    }),
    /** It was taken back, or did not work. */
    stays: (state, { payload }: PayloadAction<string>) => ({
      ...state,
      leaving: without(state.leaving, payload),
    }),
    removed: (state, { payload }: PayloadAction<string>) => ({
      ...state,
      entries:
        state.entries?.filter(({ libraryId }) => libraryId !== payload) ?? null,
    }),
    described: (state, { payload }: PayloadAction<string>) => ({
      ...state,
      description: payload,
    }),
  },
});

export const charactersReducer = slice.reducer;
export const charactersActions = slice.actions;

/** Those that a person sees; `null` until the device was asked. */
export const shownCharacters = ({
  entries,
  leaving,
}: CharactersState): readonly CharacterRecord[] | null =>
  entries?.filter(({ libraryId }) => !leaving.includes(libraryId)) ?? null;
