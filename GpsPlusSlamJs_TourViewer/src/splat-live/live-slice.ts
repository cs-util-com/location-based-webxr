/**
 * The live splat page's state and rules: what the page does now, how far the
 * round is, which round's splat is kept, and what became of a save. A round
 * that scores worse on the held-out photos than the kept one is not kept. The
 * recording, the splats themselves, the worker and the picture live outside.
 *
 * @see live-slice.ts.md
 */

import { createSlice, type PayloadAction } from "@reduxjs/toolkit";

import type { ArResult } from "./ar-numbers.js";
import type { GpuProbe } from "../splat-trainer/trainer-adapter.js";
import type { LiveStage, RoundResult } from "./live-trainer.js";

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
  /** `rest`: a round is over and waits for the person. */
  readonly phase:
    "start" | "reading" | "preparing" | "training" | "rest" | "failed";
  readonly gpu: "probing" | GpuProbe["kind"];
  readonly refusal: Refusal | null;
  /** 0 to 1 of the recording's text entries. */
  readonly read: number;
  readonly stage: LiveStage | "lining-up";
  /** 0 to 1 of the stage. */
  readonly stageDone: number;
  readonly round: number;
  readonly step: number;
  readonly from: number;
  readonly until: number;
  /** What the picture holds: nothing, the first photo, or a splat. */
  readonly shows: "nothing" | "photo" | "splat";
  /** Pieces the recording's walk has; only the first is trained. */
  readonly pieces: number;
  /** The best round so far, whose splat is shown and saved. */
  readonly kept: RoundResult | null;
  /** The last round was worse than the kept one. */
  readonly lastWasWorse: boolean;
  /** Why it stopped for good. */
  readonly failure: string | null;
  readonly save: "idle" | "saving" | "saved" | "failed";
}

const initialLiveState: LiveState = {
  ar: { status: "off", early: false, part: 0, left: 0, since: 0, results: [] },
  phase: "start",
  gpu: "probing",
  refusal: null,
  read: 0,
  stage: "photos",
  stageDone: 0,
  round: 0,
  step: 0,
  from: 0,
  until: 0,
  shows: "nothing",
  pieces: 0,
  kept: null,
  lastWasWorse: false,
  failure: null,
  save: "idle",
};

/** Whether `next` replaces `kept`: not when it scored worse, nor when it has no
 *  score where `kept` has one, which is what a failing card gives. */
const isBetter = (
  next: Pick<RoundResult, "heldOutDb" | "atCameraDb">,
  kept: Pick<RoundResult, "heldOutDb"> | null,
): boolean => {
  if (kept === null) return true;
  // Without held-out photos the others tell at least that it came to nothing.
  if (kept.heldOutDb === null) return Number.isFinite(next.atCameraDb);
  return next.heldOutDb !== null && next.heldOutDb >= kept.heldOutDb;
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
        s.step > 0 &&
        (s.phase === "training" || s.phase === "rest")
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
    /** A recording was chosen. */
    opening(s) {
      if (s.phase !== "start" || (s.refusal !== null && !s.refusal.again))
        return;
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
      s.stage = a.payload.stage;
      s.stageDone = share(a.payload.done);
    },
    photoShown(s) {
      if (s.shows === "nothing") s.shows = "photo";
    },
    splatShown(s) {
      s.shows = "splat";
    },
    stepped(
      s,
      a: PayloadAction<{ step: number; from: number; until: number }>,
    ) {
      if (s.phase !== "preparing" && s.phase !== "training") return;
      if (s.phase === "preparing") s.round = 1;
      s.phase = "training";
      ({ step: s.step, from: s.from, until: s.until } = a.payload);
    },
    roundEnded(s, a: PayloadAction<RoundResult>) {
      if (s.phase !== "training") return;
      s.phase = "rest";
      const better = isBetter(a.payload, s.kept);
      s.lastWasWorse = !better;
      if (!better) return;
      s.kept = a.payload;
      s.save = "idle";
    },
    /** "Continue": the same trainer goes on. */
    continued(s) {
      if (s.phase !== "rest") return;
      s.phase = "training";
      s.round += 1;
      s.from = s.until = s.step;
      s.lastWasWorse = false;
      if (s.save !== "saving") s.save = "idle";
    },
    /** The run is over for good; what was kept can still be saved. */
    failed(s, a: PayloadAction<string>) {
      s.phase = "failed";
      s.failure = a.payload;
    },
    saveChanged(s, a: PayloadAction<LiveState["save"]>) {
      if (s.kept !== null) s.save = a.payload;
    },
  },
});

function refuse(
  s: { phase: LiveState["phase"]; refusal: Refusal | null },
  refusal: Refusal,
): void {
  s.phase = "start";
  s.refusal = refusal;
}

export const liveActions = liveSlice.actions;
export const liveReducer = liveSlice.reducer;

/** 0 to 1 of what the thin line shows. */
export function progressOf(s: LiveState): number {
  if (s.phase === "reading") return s.read;
  if (s.phase === "preparing") return s.stageDone;
  if (s.phase !== "training") return 1;
  return s.until > s.from ? share((s.step - s.from) / (s.until - s.from)) : 0;
}
