/**
 * What a page that shows a splat package knows about it: which file is
 * open or why it was refused, and which of its stretches are waiting,
 * loading, loaded or refused, and shown. The splats, the three.js objects
 * and the file itself stay outside, in `splat-layer.ts` and the page.
 *
 * @see splat-view-slice.ts.md
 */

import { createSlice, type Draft, type PayloadAction } from "@reduxjs/toolkit";

type StretchStatus = "waiting" | "loading" | "loaded" | "refused";

export interface ViewedStretch {
  readonly number: number;
  readonly status: StretchStatus;
  readonly shown: boolean;
  /** Why it is refused, one sentence, or null. */
  readonly refusal: string | null;
}

export interface SplatViewState {
  /** The file being read or shown; each opening gets an id of its own. */
  readonly file: {
    readonly id: string;
    readonly status: "reading" | "open" | "refused";
    /** Why it is refused, one sentence, or null. */
    readonly refusal: string | null;
  } | null;
  readonly stretches: readonly ViewedStretch[];
}

const initialState: SplatViewState = { file: null, stretches: [] };

/** A step of one opening: `file` is its id, so a step of a file that was
 *  replaced meanwhile changes nothing. */
type OfFile<T = object> = PayloadAction<{ file: string } & T>;

const splatViewSlice = createSlice({
  name: "splatView",
  initialState,
  reducers: {
    fileOpening(s, { payload }: OfFile) {
      s.file = { id: payload.file, status: "reading", refusal: null };
      s.stretches = [];
    },
    fileRefused(s, { payload }: OfFile<{ sentence: string }>) {
      if (s.file?.id !== payload.file || s.file.status !== "reading") return;
      s.file.status = "refused";
      s.file.refusal = payload.sentence;
    },
    fileOpened(s, { payload }: OfFile<{ stretches: readonly number[] }>) {
      if (s.file?.id !== payload.file || s.file.status !== "reading") return;
      s.file.status = "open";
      s.stretches = payload.stretches.map((number) => ({
        number,
        status: "waiting",
        shown: true,
        refusal: null,
      }));
    },
    stretchLoading(s, { payload }: OfFile<{ number: number }>) {
      const stretch = stretchOf(s, payload);
      if (stretch?.status === "waiting") stretch.status = "loading";
    },
    stretchLoaded(s, { payload }: OfFile<{ number: number }>) {
      const stretch = stretchOf(s, payload);
      if (stretch?.status === "loading") stretch.status = "loaded";
    },
    /** A loaded stretch was given back; it can be loaded again. */
    stretchLetGo(s, { payload }: OfFile<{ number: number }>) {
      const stretch = stretchOf(s, payload);
      if (stretch?.status === "loaded") stretch.status = "waiting";
    },
    stretchRefused(
      s,
      { payload }: OfFile<{ number: number; sentence: string }>,
    ) {
      const stretch = stretchOf(s, payload);
      if (stretch?.status !== "loading") return;
      stretch.status = "refused";
      stretch.refusal = payload.sentence;
    },
    stretchShown(s, { payload }: OfFile<{ number: number; shown: boolean }>) {
      const stretch = stretchOf(s, payload);
      if (stretch !== undefined) stretch.shown = payload.shown;
    },
  },
});

function stretchOf(
  s: Draft<SplatViewState>,
  { file, number }: { file: string; number: number },
): Draft<ViewedStretch> | undefined {
  return s.file?.id === file
    ? s.stretches.find((stretch) => stretch.number === number)
    : undefined;
}

export const splatViewActions = splatViewSlice.actions;
export const splatViewReducer = splatViewSlice.reducer;
