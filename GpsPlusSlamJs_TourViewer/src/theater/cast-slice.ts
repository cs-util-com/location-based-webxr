/**
 * Where a person is on the page on which they put together who plays: which
 * layers are open, what is being chosen, what runs and what was said.
 *
 * Sidecar: `cast-slice.ts.md`.
 */

import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { TheaterScene } from "../theater-document";
import type { PageRootState } from "./page-slice";
import type { Behind } from "./picture-background";
import type { SavedCharacter } from "./saved-characters";
import type { Answer, Answers } from "./text-speakers";

/** What of an open figure is shown and can be changed. */
export type CastTab = "picture" | "head" | "height";

/** How many poses a sheet has that somebody was cut from. */
export type Poses = 4 | 8;

/** Whom somebody is to look like. The file itself is held by the page. With
 *  `poses` the figure was cut from a sheet of them. */
export type Chosen =
  | { readonly is: "painted"; readonly libraryId: string }
  | { readonly is: "saved"; readonly id: string }
  | { readonly is: "file"; readonly poses?: Poses };

/** What came up from the lower edge.
 *  - `add`: whom to choose, for a new one or, with `actorId`, for one who
 *    plays already.
 *  - `name`: how the chosen one is called.
 *  - `remove`: whether to take out somebody who has takes.
 *  - `speakers`: who says the lines of the names that nobody has. */
type CastSheet =
  | { readonly is: "add"; readonly actorId: string | null }
  | { readonly is: "name"; readonly chosen: Chosen; readonly name: string }
  | { readonly is: "remove"; readonly actorId: string }
  | { readonly is: "speakers"; readonly answers: Answers };

/** One thing at a time: a picture is read, the poses of a sheet are cut out,
 *  somebody is put on the stage, gets another picture, or loses what is behind
 *  them. Or a text comes from what was copied or out of a file, or a prompt is
 *  copied. */
type CastBusy =
  | "reading"
  | "posing"
  | "adding"
  | "changing"
  | "cutting"
  | "pasting"
  | "opening"
  | "copying";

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
  /** The page of the text is open, over the stage. */
  readonly isText: boolean;
  /** The text as far as it is typed; `null` while nothing of it was. */
  readonly textDraft: string | null;
  /** The same as far as it was read: a long text is not read with each key. */
  readonly textRead: string | null;
  /** The script, and what waited beside it, as they were when the page of the
   *  text was opened. */
  readonly textBefore: Pick<TheaterScene, "parts" | "typed">;
  readonly sheet: CastSheet | null;
  readonly busy: CastBusy | null;
  /** What came of the last step. */
  readonly said: { readonly text: string; readonly isBad: boolean } | null;
  /** The figures that were cut from a sheet, by their ids. The page still has
   *  the whole picture of each. */
  readonly cuts: Readonly<Record<string, Poses>>;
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
  isText: false,
  textDraft: null,
  textRead: null,
  textBefore: {},
  sheet: null,
  busy: null,
  said: null,
  cuts: {},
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
      ...{ isText: false, textDraft: null, textRead: null, textBefore: {} },
      nameDraft: actorId === s.actorId ? s.nameDraft : null,
      proofs: actorId === null ? 0 : s.proofs + 1,
    }),
    /** The name of the open figure as far as it is written, or none is. */
    nameWritten: (s, { payload }: PayloadAction<string | null>): CastState => ({
      ...s,
      nameDraft: payload,
    }),
    /** The page of the text, as it is in the play. */
    textOpened: (
      s,
      { payload }: PayloadAction<CastState["textBefore"]>,
    ): CastState => ({
      ...s,
      ...{ actorId: null, tab: "picture", nameDraft: null, sheet: null },
      ...{ isText: true, textDraft: null, textRead: null, said: null },
      textBefore: payload,
    }),
    /** The text as far as it is typed. */
    textWritten: (s, { payload }: PayloadAction<string>): CastState => ({
      ...s,
      ...{ textDraft: payload, textRead: payload, said: null },
    }),
    /** The text is out of the play, and nothing waits any more. The lines keep
     *  their ids for a text that comes instead. */
    textLeft: (s): CastState => ({
      ...s,
      ...{ textDraft: null, textRead: null, said: null },
      textBefore: s.textBefore.parts ? { parts: s.textBefore.parts } : {},
    }),
    /** The text as far as it is typed; it is read later. */
    textGrown: (s, { payload }: PayloadAction<string>): CastState => ({
      ...s,
      ...{ textDraft: payload, said: null },
    }),
    textCaughtUp: (s): CastState => ({ ...s, textRead: s.textDraft }),
    /** Who says the lines of the name with this key. */
    speakerChosen: (
      s,
      {
        payload: { key, answer },
      }: PayloadAction<{ readonly key: string; readonly answer: Answer }>,
    ): CastState =>
      s.sheet?.is === "speakers"
        ? {
            ...s,
            sheet: {
              ...s.sheet,
              answers: { ...s.sheet.answers, [key]: answer },
            },
          }
        : s,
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
    cutSeen: (
      s,
      {
        payload: { figureId, poses },
      }: PayloadAction<{ readonly figureId: string; readonly poses: Poses }>,
    ): CastState => ({ ...s, cuts: { ...s.cuts, [figureId]: poses } }),
    proofAsked: (s): CastState => ({ ...s, proofs: s.proofs + 1 }),
    /** Closes what is on top: a name goes back to whom to choose. */
    layerClosed: (s): CastState => {
      if (s.sheet?.is === "name") {
        return { ...s, sheet: { is: "add", actorId: null }, said: null };
      }
      if (s.sheet !== null) return { ...s, sheet: null, said: null };
      if (s.isText) {
        const { isText, textDraft, textRead, textBefore } = initialState;
        return { ...s, isText, textDraft, textRead, textBefore, said: null };
      }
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

/** Whether what runs can be called off, by going back: nothing is written. */
export const mayCallOff = (busy: CastState["busy"]): boolean =>
  busy === null || !["adding", "changing", "cutting"].includes(busy);

/** How many layers lie over the start page: so often the back gesture closes
 *  one. */
export function layersOf({
  isOpen,
  actorId,
  isText,
  sheet,
}: CastState): number {
  if (!isOpen) return 0;
  const sheets = sheet === null ? 0 : sheet.is === "name" ? 2 : 1;
  return 1 + (actorId === null && !isText ? 0 : 1) + sheets;
}
