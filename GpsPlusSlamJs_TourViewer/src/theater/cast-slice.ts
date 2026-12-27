/**
 * Where a person is on the page on which they put together who plays: which
 * layers are open, what is being chosen, what runs and what was said.
 *
 * Sidecar: `cast-slice.ts.md`.
 */

import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { PageRootState } from "./page-slice";
import type { Behind } from "./picture-background";
import type { SavedCharacter } from "./saved-characters";

/** What of an open figure is shown and can be changed. */
export type CastTab = "picture" | "head" | "height";

/** Whom somebody is to look like. The file itself is held by the page. */
export type Chosen =
  | { readonly is: "painted"; readonly libraryId: string }
  | { readonly is: "saved"; readonly id: string }
  | { readonly is: "file" };

/** What came up from the lower edge.
 *  - `add`: whom to choose, for a new one or, with `actorId`, for one who
 *    plays already.
 *  - `name`: how the chosen one is called.
 *  - `remove`: whether to take out somebody who has takes. */
type CastSheet =
  | { readonly is: "add"; readonly actorId: string | null }
  | { readonly is: "name"; readonly chosen: Chosen; readonly name: string }
  | { readonly is: "remove"; readonly actorId: string };

/** One thing at a time: a picture is read, the poses of a sheet are cut out,
 *  somebody is put on the stage, gets another picture, or loses what is behind
 *  them. */
type CastBusy = "reading" | "posing" | "adding" | "changing" | "cutting";
/** Nothing is written yet, so that going back can call it off. */
export const canCallOff = (busy: CastBusy | null): boolean =>
  busy === "reading" || busy === "posing";

/** A figure that was cut from a sheet of poses. */
interface CutFrom {
  readonly poses: 4 | 8;
  /** `null` while it has no name and is not in the play. */
  readonly figureId: string | null;
}

type Library =
  | { readonly is: "reading" }
  | { readonly is: "ready"; readonly all: readonly SavedCharacter[] }
  | { readonly is: "failed"; readonly why: string };

export interface CastState {
  readonly isOpen: boolean;
  /** The figure that is open, over the stage. */
  readonly actorId: string | null;
  readonly tab: CastTab;
  /** The name of the open figure as far as it is written; `null` while none
   *  is. */
  readonly nameDraft: string | null;
  readonly sheet: CastSheet | null;
  readonly busy: CastBusy | null;
  /** What came of the last step. */
  readonly said: { readonly text: string; readonly isBad: boolean } | null;
  /** The last one of those. The page still has the whole picture of it. */
  readonly cutFrom: CutFrom | null;
  readonly library: Library;
  /** What is behind the figures whose pictures were looked at, by their ids. */
  readonly behind: Readonly<Record<string, Behind>>;
  /** How often the open figure was asked to nod and speak. */
  readonly proofs: number;
}

export interface CastRootState extends PageRootState {
  readonly cast: CastState;
}

const initialState: CastState = {
  isOpen: false,
  actorId: null,
  tab: "picture",
  nameDraft: null,
  sheet: null,
  busy: null,
  said: null,
  cutFrom: null,
  library: { is: "reading" },
  behind: {},
  proofs: 0,
};

const castSlice = createSlice({
  name: "theaterCast",
  initialState,
  reducers: {
    /** The stage of the play that is open. */
    castOpened: (s): CastState => ({
      ...initialState,
      library: s.library,
      isOpen: true,
    }),
    castClosed: (s): CastState => ({ ...initialState, library: s.library }),
    /** This figure is open, or only the stage; nothing lies over it. */
    figureOpened: (
      s,
      {
        payload: { actorId, tab = "picture" },
      }: PayloadAction<{
        readonly actorId: string | null;
        readonly tab?: CastTab;
      }>,
    ): CastState => ({
      ...s,
      ...{ actorId, tab, sheet: null, said: null },
      nameDraft: actorId === s.actorId ? s.nameDraft : null,
      proofs: actorId === null ? 0 : s.proofs + 1,
    }),
    /** The name of the open figure as far as it is written, or none is. */
    nameWritten: (s, { payload }: PayloadAction<string | null>): CastState => ({
      ...s,
      nameDraft: payload,
    }),
    tabChosen: (s, { payload }: PayloadAction<CastTab>): CastState => ({
      ...s,
      tab: payload,
      said: null,
      proofs: payload === "head" ? s.proofs + 1 : s.proofs,
    }),
    sheetShown: (
      s,
      { payload }: PayloadAction<CastSheet | null>,
    ): CastState => ({ ...s, sheet: payload, said: null }),
    /** The name of whom is to be added, as far as it is written. */
    nameTyped: (s, { payload }: PayloadAction<string>): CastState =>
      s.sheet?.is === "name"
        ? { ...s, sheet: { ...s.sheet, name: payload } }
        : s,
    castBegun: (s, { payload }: PayloadAction<CastBusy>): CastState => ({
      ...s,
      busy: payload,
      said: null,
    }),
    /** What ran is over, and nothing is said of it. */
    castEnded: (s): CastState => ({ ...s, busy: null }),
    castSaid: (
      s,
      {
        payload: { text, isBad = false },
      }: PayloadAction<{ readonly text: string; readonly isBad?: boolean }>,
    ): CastState => ({ ...s, busy: null, said: { text, isBad } }),
    libraryRead: (s, { payload }: PayloadAction<Library>): CastState => ({
      ...s,
      library: payload,
    }),
    behindSeen: (
      s,
      {
        payload: { figureId, behind },
      }: PayloadAction<{
        readonly figureId: string;
        readonly behind: Behind;
      }>,
    ): CastState => ({ ...s, behind: { ...s.behind, [figureId]: behind } }),
    cutSeen: (s, { payload }: PayloadAction<CutFrom | null>): CastState => ({
      ...s,
      cutFrom: payload,
    }),
    proofAsked: (s): CastState => ({ ...s, proofs: s.proofs + 1 }),
    /** Closes what is on top: a name goes back to whom to choose. */
    layerClosed: (s): CastState => {
      if (s.sheet?.is === "name") {
        const isLeft = s.cutFrom?.figureId === null;
        return {
          ...s,
          ...{ sheet: { is: "add", actorId: null }, said: null },
          cutFrom: isLeft ? null : s.cutFrom,
        };
      }
      if (s.sheet !== null) return { ...s, sheet: null, said: null };
      if (s.actorId !== null) {
        const { tab, nameDraft } = initialState;
        return { ...s, actorId: null, tab, nameDraft, said: null };
      }
      return { ...initialState, library: s.library };
    },
  },
});

export const castActions = castSlice.actions;
export const castReducer = castSlice.reducer;

/** How many layers lie over the start page: so often the back gesture closes
 *  one. */
export function layersOf({ isOpen, actorId, sheet }: CastState): number {
  if (!isOpen) return 0;
  const sheets = sheet === null ? 0 : sheet.is === "name" ? 2 : 1;
  return 1 + (actorId === null ? 0 : 1) + sheets;
}
