/**
 * The scan of this phone that waits for its splat on the live page: what the
 * look for it found, whether it may still start by itself, and what is being
 * done with it. The copy itself, its lock and the storage live outside.
 *
 * @see scan-slice.ts.md
 */

import { createSlice, type PayloadAction } from "@reduxjs/toolkit";

import { canTrain, type LiveState } from "./live-slice.js";

export interface ScanState {
  /** The scan the page's address asks for: "Continue" was pressed on it. */
  readonly asked: string | null;
  /** `gone`: the one asked for has no copy here. `damaged`, `unreadable`: it
   *  has one that cannot be used, or not now. */
  readonly look:
    "looking" | "none" | "found" | "damaged" | "gone" | "unreadable";
  /** Which one the rest is about; null where the look does not say. */
  readonly id: string | null;
  /** The file the person has, as far as is known. */
  readonly fileName: string | null;
  /** When it was handed over, ms since the epoch. */
  readonly handedAt: number;
  /** How often a splat of it was begun. */
  readonly tries: number;
  /** The one start by itself was not used up yet. */
  readonly mayStart: boolean;
  readonly busy: "opening" | "removing" | "sharing" | null;
  /** The person's file can be opened without a file dialog. */
  readonly reopens: boolean;
  /** The file of the unused scan this one took the place of. */
  readonly replaced: string | null;
  /** The recorder has a scan that never became a file. */
  readonly unfinished: boolean;
  /** What did not work the last time. */
  readonly trouble: "in-use" | "not-removed" | "not-shared" | "no-file" | null;
}

/** What a look found of the scan. */
export type ScanFound = Pick<ScanState, "look"> &
  Partial<
    Pick<
      ScanState,
      | "id"
      | "fileName"
      | "handedAt"
      | "tries"
      | "reopens"
      | "replaced"
      | "unfinished"
    >
  >;

const nothing = {
  ...{ id: null, fileName: null, handedAt: 0, tries: 0 },
  ...{ reopens: false, replaced: null, unfinished: false },
};
const initial: ScanState = {
  ...{ asked: null, look: "none", ...nothing },
  ...{ mayStart: false, busy: null, trouble: null },
};

const scanSlice = createSlice({
  name: "splatScan",
  initialState: initial,
  reducers: {
    /** The page opened, with the scan its address asks for or none. */
    visited(s, { payload: asked }: PayloadAction<string | null>) {
      Object.assign(s, { ...initial, asked, look: "looking" });
      s.mayStart = asked !== null;
    },
    looked(s, { payload: found }: PayloadAction<ScanFound>) {
      const same = s.id !== null && s.id === found.id;
      Object.assign(s, nothing, found);
      if (!same) s.trouble = null;
    },
    /** It started by itself, or something else came first. */
    startSpent(s) {
      s.mayStart = false;
    },
    began(s, a: PayloadAction<NonNullable<ScanState["busy"]>>) {
      s.busy = a.payload;
      s.trouble = null;
    },
    /** A try was noted. */
    tried(s) {
      s.tries++;
    },
    done(s, a: PayloadAction<ScanState["trouble"] | undefined>) {
      s.busy = null;
      s.trouble = a.payload ?? null;
      if (a.payload === "no-file") s.reopens = false;
    },
    /** The address asks for none any more. */
    unasked(s) {
      s.asked = null;
    },
  },
});

export const scanActions = scanSlice.actions;
export const scanReducer = scanSlice.reducer;

/** Whether the scan starts by itself now: once at most, only the one the
 *  address asks for, only at its first try, and only where it is certain that
 *  no earlier run is there. `never`: something came first, for good. */
export function automatic(
  live: LiveState,
  scan: ScanState,
): "wait" | "start" | "never" {
  if (!scan.mayStart) return "never";
  if (live.phase !== "start" || live.sorting || live.open !== "run")
    return "never";
  if (live.earlier === "looking" || live.earlier === "opening") return "wait";
  if (live.earlier !== "none") return "never";
  if (scan.look === "looking" || live.gpu === "probing") return "wait";
  const isIt = scan.look === "found" && scan.id === scan.asked;
  return isIt && scan.tries === 0 && canTrain(live) ? "start" : "never";
}

/** Whether another scan waits beside the run that is there. The run's own is
 *  not spoken of. */
export const waitsBeside = (live: LiveState, scan: ScanState): boolean =>
  live.phase !== "start" &&
  scan.id !== live.scan &&
  (scan.look === "found" ||
    // Asked for, but without a copy that can be used.
    (scan.asked !== null && ["damaged", "gone"].includes(scan.look)));
