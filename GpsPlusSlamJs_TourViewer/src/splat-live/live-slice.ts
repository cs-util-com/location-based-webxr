/**
 * The live splat page's state and rules: what the page does now, how far the
 * run is, whether it is held or ending, which splat can be saved, and what
 * became of a save and of an export. The recording, the splats themselves, the worker and the
 * picture live outside.
 *
 * @see live-slice.ts.md
 */

import { createSlice, type PayloadAction } from "@reduxjs/toolkit";

import type { SplatFileKind } from "../splat-view/splat-package-format.js";
import type { ArResult } from "./ar-numbers.js";
import type { GpuProbe } from "../splat-trainer/trainer-adapter.js";
import type { RunOver } from "./kept-run-format.js";
import type { LiveStage, RunResult } from "./live-trainer.js";
import { FINISH_STEPS } from "./run-plan.js";

/** What the page shows large, in place of the view. */
export interface Refusal {
  readonly head: string;
  readonly body: readonly string[];
  /** Another recording may do. */
  readonly again: boolean;
}

export const AR_PARTS = [
  { share: 0, label: "AR alone" },
  { share: 0.25, label: "Training a quarter of the time" },
  { share: 0.5, label: "Training half the time" },
  { share: 1, label: "Training all the time" },
  { share: 0, label: "AR alone again" },
] as const;
export const PART_SECONDS = 90;

/** What each file of the splat alone would take, bytes; null for an SPZ that
 *  could not be made. */
export interface FileSizes {
  readonly spz: number | null;
  readonly ply: number;
}
/** The splat as one file. `choosing`: the control offers its kinds. */
export type LiveExport =
  | { readonly status: "closed" | "preparing" | "done" | "failed" }
  | { readonly status: "choosing"; readonly sizes: FileSizes }
  | {
      readonly status: "writing";
      readonly sizes: FileSizes;
      readonly kind: SplatFileKind;
    };

export interface LiveState {
  readonly ar: {
    readonly status:
      | "off"
      | "checking"
      | "unsupported"
      | "ready"
      | "starting"
      | "running"
      | "done"
      | "error";
    readonly early: boolean;
    readonly part: number;
    readonly left: number;
    readonly since: number;
    readonly results: readonly ArResult[];
  };
  /** `returned`: a run of an earlier visit is in the picture and waits for a
   *  word; `paused`: held until "Continue"; `finishing`: the last steps after
   *  "Good enough"; `ended`: over for good, with a score unless it was ended
   *  as it came back. */
  readonly phase:
    | "start"
    | "returned"
    | "reading"
    | "preparing"
    | "training"
    | "paused"
    | "finishing"
    | "ended"
    | "failed";
  /** What an earlier visit left, as the start page tells it: nothing it knows
   *  of, a look that still runs, a splat on its way into the picture, or why
   *  there is none. `left`: it was there, and another recording was opened. */
  readonly earlier:
    | "none"
    | "looking"
    | "opening"
    | "left"
    | "not-shown"
    | "newer"
    | "unreadable"
    | "damaged";
  /** This run came back: it had stopped on its way, or was over and never
   *  saved. */
  readonly back: "stopped" | "over" | null;
  /** How often it stopped in a row without a newer splat being stored. */
  readonly stopped: number;
  /** Nothing of this run can be stored just now. */
  readonly unkept: boolean;
  /** A splat of this run is on the disk for sure. */
  readonly stored: boolean;
  readonly gpu: "probing" | GpuProbe["kind"];
  readonly refusal: Refusal | null;
  /** 0 to 1 of the recording's text entries. */
  readonly read: number;
  readonly stage: LiveStage | "lining-up";
  /** 0 to 1 of the stage. */
  readonly stageDone: number;
  readonly step: number;
  /** Where the plan, or the finish, began and where it ends. */
  readonly from: number;
  readonly until: number;
  /** Whole minutes until the first look or the end; null: not known. */
  readonly minutes: number | null;
  /** The person moves the view, so the training rests. */
  readonly turning: boolean;
  /** The person ended the run with "Good enough". */
  readonly enough: boolean;
  /** What the picture holds: nothing, the first photo, or a splat. */
  readonly shows: "nothing" | "photo" | "splat";
  /** Pieces the recording's walk has; only the first is trained. */
  readonly pieces: number;
  /** The splat that can be saved: the newest one the picture showed, without
   *  a result, and at the end the scored one. */
  readonly kept: {
    readonly step: number;
    readonly result: RunResult | null;
  } | null;
  /** Why it stopped for good. */
  readonly failure: string | null;
  readonly save: "idle" | "saving" | "saved" | "failed";
  readonly export: LiveExport;
}

const initialLiveState: LiveState = {
  ar: { status: "off", early: false, part: 0, left: 0, since: 0, results: [] },
  phase: "start",
  ...{ earlier: "none", back: null, stopped: 0 },
  ...{ unkept: false, stored: false },
  gpu: "probing",
  refusal: null,
  read: 0,
  stage: "photos",
  stageDone: 0,
  step: 0,
  from: 0,
  until: 0,
  minutes: null,
  turning: false,
  enough: false,
  shows: "nothing",
  pieces: 0,
  kept: null,
  failure: null,
  save: "idle",
  export: { status: "closed" },
};

const share = (x: number): number =>
  Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0;

const liveSlice = createSlice({
  name: "splatLive",
  initialState: initialLiveState,
  reducers: {
    arChecking(s) {
      if (s.ar.status === "off") s.ar.status = "checking";
    },
    arSupported(s, a: PayloadAction<boolean>) {
      if (s.ar.status === "checking" || s.ar.status === "off")
        s.ar.status = a.payload ? "ready" : "unsupported";
    },
    arRequested(s) {
      if (
        // After an error too: a refused camera can be allowed and tried again.
        (s.ar.status === "ready" || s.ar.status === "error") &&
        s.phase === "training"
      )
        s.ar.status = "starting";
    },
    arStarted(s, a: PayloadAction<number>) {
      if (s.ar.status !== "starting") return;
      s.ar.status = "running";
      s.ar.part = 1;
      s.ar.left = PART_SECONDS;
      s.ar.since = a.payload;
    },
    arTick(s, a: PayloadAction<number>) {
      if (s.ar.status === "running")
        s.ar.left = Math.max(
          0,
          Math.ceil(PART_SECONDS - (a.payload - s.ar.since) / 1000),
        );
    },
    arMeasured(
      s,
      a: PayloadAction<{ result: ArResult; at: number; early: boolean }>,
    ) {
      const ar = s.ar;
      if (ar.status !== "running" || ar.results.length >= ar.part) return;
      ar.results.push(a.payload.result);
      if (a.payload.early || ar.part === AR_PARTS.length) {
        ar.early = a.payload.early;
        ar.left = 0;
        return;
      }
      ar.part++;
      ar.left = PART_SECONDS;
      ar.since = a.payload.at;
    },
    arEnded(s) {
      if (s.ar.status === "running" || s.ar.status === "starting")
        s.ar.status = s.ar.results.length ? "done" : "error";
    },
    probed(
      s,
      a: PayloadAction<{ kind: GpuProbe["kind"]; refusal: Refusal | null }>,
    ) {
      s.gpu = a.payload.kind;
      if (a.payload.refusal !== null) refuse(s, a.payload.refusal);
    },
    /** What became of the run of an earlier visit, while it is not there. */
    earlierRun(s, a: PayloadAction<LiveState["earlier"]>) {
      if (s.phase === "start") s.earlier = a.payload;
    },
    /** The splat of an earlier visit is in the picture. */
    cameBack(
      s,
      a: PayloadAction<{
        step: number;
        until: number;
        over: RunOver;
        result: RunResult | null;
        stopped: number;
        pieces?: number | undefined;
      }>,
    ) {
      if (s.phase !== "start" || s.earlier !== "opening") return;
      const { step, until, over, result, stopped } = a.payload;
      s.step = step;
      s.earlier = "none";
      s.shows = "splat";
      s.kept = { step, result };
      s.until = Math.max(step, until);
      s.stopped = stopped;
      s.stored = true;
      s.pieces = a.payload.pieces ?? 1;
      s.enough = over === "enough";
      s.back = over === null ? "stopped" : "over";
      s.phase = over === null ? "returned" : "ended";
    },
    /** "Go on": the photos and the card are made ready again. */
    wentOn(s) {
      if (s.phase !== "returned" || !canTrain(s)) return;
      s.phase = "preparing";
      s.stage = "photos";
      s.stageDone = 0;
    },
    /** Whether the newest stored splat outlives a crash. */
    keptChanged(s, a: PayloadAction<boolean>) {
      s.unkept = !a.payload;
      s.stored ||= a.payload;
    },
    /** A recording was chosen. */
    opening(s) {
      const again = s.refusal === null || s.refusal.again;
      // Until it is known whether a splat was left here, nothing may take its
      // place unseen.
      if (!again || s.earlier === "looking" || s.earlier === "opening") return;
      if (canReplace(s)) {
        const { gpu, ar } = s;
        Object.assign(s, { ...initialLiveState, gpu, ar, earlier: "left" });
      }
      if (s.phase !== "start") return;
      s.phase = "reading";
      s.refusal = null;
      s.read = 0;
    },
    readOn(s, a: PayloadAction<number>) {
      if (s.phase === "reading") s.read = Math.max(s.read, share(a.payload));
    },
    /** The recording cannot be used; another one may. */
    refused(s, a: PayloadAction<Refusal>) {
      if (s.phase === "reading" || s.phase === "preparing")
        refuse(s, a.payload);
    },
    opened(s, a: PayloadAction<{ pieces: number }>) {
      if (s.phase !== "reading") return;
      s.phase = "preparing";
      s.pieces = a.payload.pieces;
    },
    stageReached(
      s,
      a: PayloadAction<{ stage: LiveState["stage"]; done: number }>,
    ) {
      if (s.phase !== "preparing") return;
      if (s.stage !== a.payload.stage) s.minutes = null;
      s.stage = a.payload.stage;
      s.stageDone = share(a.payload.done);
    },
    photoShown(s) {
      if (s.shows === "nothing") s.shows = "photo";
    },
    /** The splat of `step` is in the picture; the start splats have step 0. */
    splatShown(s, a: PayloadAction<number>) {
      s.shows = "splat";
      if (a.payload <= (s.kept?.step ?? 0)) return;
      s.kept = { step: a.payload, result: null };
      if (s.save !== "saving") s.save = "idle";
      // What it offered is the older one; one on its way still arrives.
      if (s.export.status !== "writing") s.export = { status: "closed" };
    },
    turned(s, a: PayloadAction<boolean>) {
      s.turning = a.payload;
    },
    minutesLeft(s, a: PayloadAction<number | null>) {
      s.minutes = a.payload;
    },
    stepped(
      s,
      a: PayloadAction<{ step: number; from: number; until: number }>,
    ) {
      const { step, from, until } = a.payload;
      if (s.phase === "preparing") {
        s.phase = "training";
        s.minutes = null;
      }
      const trains = s.phase === "training" || s.phase === "paused";
      // A late word of the plan, whose steps begin at 0, is none of the finish.
      if (!trains && (s.phase !== "finishing" || from === 0)) return;
      ({ step: s.step, from: s.from, until: s.until } = { step, from, until });
    },
    /** "Pause". Not while AR measures: that sets the pace itself. */
    paused(s) {
      if (s.phase !== "training" || busyAr(s)) return;
      s.phase = "paused";
    },
    continued(s) {
      if (s.phase === "paused") s.phase = "training";
    },
    /** "Good enough": only once it is paused, and for good. A run that came
     *  back ends as it is: calculating may be what had stopped it. */
    goodEnough(s) {
      if (s.phase === "returned") {
        s.phase = "ended";
        s.enough = true;
      }
      if (s.phase !== "paused") return;
      s.phase = "finishing";
      s.enough = true;
      s.minutes = null;
      s.from = s.step;
      s.until = s.step + FINISH_STEPS;
    },
    /** The run is over, by itself or after the finish. */
    ended(s, a: PayloadAction<RunResult>) {
      if (
        s.phase !== "training" &&
        // One that came back past the end of its plan makes no step.
        s.phase !== "preparing" &&
        // It ended by itself just as the person paused it.
        s.phase !== "paused" &&
        s.phase !== "finishing"
      )
        return;
      s.phase = "ended";
      s.kept = { step: a.payload.step, result: a.payload };
      s.save = "idle";
      s.export = { status: "closed" };
    },
    /** The run is over for good; what was kept can still be saved. */
    failed(s, a: PayloadAction<string>) {
      s.phase = "failed";
      s.failure = a.payload;
    },
    saveChanged(s, a: PayloadAction<LiveState["save"]>) {
      if (!canSave(s)) return;
      if (a.payload === "saving") {
        if (busyExport(s)) return;
        s.export = { status: "closed" };
      }
      s.save = a.payload;
    },
    /** "Export splat": its files are made, for their sizes. */
    exportOpened(s) {
      if (!canSave(s) || s.save === "saving" || busyExport(s)) return;
      s.export = { status: "preparing" };
    },
    exportOffered(s, a: PayloadAction<FileSizes>) {
      if (s.export.status === "preparing")
        s.export = { status: "choosing", sizes: a.payload };
    },
    /** A tap beside the choice. */
    exportClosed(s) {
      if (s.export.status === "choosing") s.export = { status: "closed" };
    },
    exportChosen(s, a: PayloadAction<SplatFileKind>) {
      if (s.export.status !== "choosing") return;
      const { sizes } = s.export;
      if (sizes[a.payload] === null) return;
      s.export = { status: "writing", sizes, kind: a.payload };
    },
    /** `dismissed`: the person closed the browser's dialog, and may choose
     *  again. */
    exportEnded(s, a: PayloadAction<"done" | "dismissed" | "failed">) {
      const { export: was } = s;
      if (was.status !== "writing" && was.status !== "preparing") return;
      if (a.payload !== "dismissed") s.export = { status: a.payload };
      else if (was.status === "writing")
        s.export = { status: "choosing", sizes: was.sizes };
    },
  },
});

function refuse(
  s: {
    phase: LiveState["phase"];
    refusal: Refusal | null;
    readonly back: LiveState["back"];
  },
  refusal: Refusal,
): void {
  // A splat that came back needs no such card to be looked at and saved.
  if (s.back === null) s.phase = "start";
  s.refusal = refusal;
}

export const liveActions = liveSlice.actions;
export const liveReducer = liveSlice.reducer;

/** Whether the browser has a graphics card for the training, as far as is
 *  known. */
export const canTrain = (s: Pick<LiveState, "gpu">): boolean =>
  s.gpu !== "no-webgpu" && s.gpu !== "no-adapter";

/** Whether another recording may take the place of a run that came back: not
 *  once it went on, nor while it is saved or exported. */
export const canReplace = (
  s: Pick<LiveState, "phase" | "back" | "save" | "export" | "refusal">,
): boolean =>
  (s.refusal === null || s.refusal.again) &&
  (s.phase === "returned" ||
    (s.phase === "ended" &&
      s.back === "over" &&
      (s.save === "idle" || s.save === "failed") &&
      !busyExport(s)));

/** Whether AR starts or runs. */
export const busyAr = (s: Pick<LiveState, "ar">): boolean =>
  s.ar.status === "starting" || s.ar.status === "running";

/** Whether there is something to save, and the run is over. */
export const canSave = (s: Pick<LiveState, "kept" | "phase">): boolean =>
  s.kept !== null && (s.phase === "ended" || s.phase === "failed");

/** Whether the export has the control: a save must not start beside it. */
const busyExport = (s: Pick<LiveState, "export">): boolean =>
  ["preparing", "choosing", "writing"].includes(s.export.status);

/** The part of the ring that is full when the training begins. */
const PREPARED = 0.2;
/** Where each stage begins and ends in the preparation. */
const STAGES: Readonly<Record<LiveState["stage"], readonly [number, number]>> =
  {
    "lining-up": [0, 0.7],
    photos: [0.7, 0.9],
    start: [0.9, 0.95],
    card: [0.95, 1],
  };

/** 0 to 1 of the ring: the whole run, and the finish by itself. */
export function progressOf(s: LiveState): number {
  if (s.phase === "ended") return 1;
  if (s.phase === "finishing")
    return s.until > s.from ? share((s.step - s.from) / (s.until - s.from)) : 1;
  if (s.step > 0) return PREPARED + (1 - PREPARED) * share(s.step / s.until);
  if (s.phase !== "preparing") return 0;
  // The recording is still being read: the photos' own stage begins later.
  if (s.stage === "photos" && s.stageDone === 0) return 0;
  const [from, to] = STAGES[s.stage];
  return PREPARED * (from + (to - from) * s.stageDone);
}
