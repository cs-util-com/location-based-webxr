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
  /** One file for each splat, in a zip. */
  readonly zipped?: boolean;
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
  /** The scan of this phone the run is made from, by its id; null for a file
   *  the person chose. */
  readonly scan: string | null;
  /** What the person has open. While it is a saved splat, the run is as it
   *  was and waits; what the saved one does is in the viewer's state. */
  readonly open: "run" | "saved";
  /** A chosen file is looked into, to tell its kind. */
  readonly sorting: boolean;
  /** The line through what is finished, as long as there is one: how long it
   *  is and where on it somebody was last, metres. */
  readonly walk: { readonly lengthM: number; readonly atM: number } | null;
  /** The finished pieces are in the picture, in place of the newest splat. */
  readonly walks: boolean;
  /** They could not be shown the last time. */
  readonly walkFailed: boolean;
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
  /** `asking`: the walk has several pieces, and nothing calculates until it is
   *  said which are made; `returned`: a run of an earlier visit is in the
   *  picture and waits for a word; `preparing`, `training` and `finishing`: of
   *  the piece in progress; `paused`: held until "Continue"; `finishing`: the last steps after
   *  "Good enough"; `ended`: over for good, with a score unless it was ended
   *  as it came back. */
  readonly phase:
    | "start"
    | "returned"
    | "reading"
    | "asking"
    | "preparing"
    | "training"
    | "paused"
    | "finishing"
    | "ended"
    | "failed";
  /** What an earlier visit left, as the start page tells it: nothing it knows
   *  of, a look that still runs, a splat on its way into the picture, or why
   *  there is none. `left`: it was there, and another recording was opened.
   *  `held`: another tab makes a splat. */
  readonly earlier:
    | "none"
    | "looking"
    | "opening"
    | "left"
    | "held"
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
  /** Whether this device can scan: its browser has AR. */
  readonly scans: "asking" | "here" | "elsewhere";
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
  /** Pieces the recording's walk has. */
  readonly pieces: number;
  /** So many of them are made, from the first on: all, or one. */
  readonly goal: number;
  /** The number of the one in progress, from 1. */
  readonly piece: number;
  /** The numbers of those that are over and have a splat. */
  readonly finished: readonly number[];
  /** The numbers of those that gave none; the others go on. */
  readonly leftOut: readonly number[];
  /** The piece in progress is over, and the next one waits for a word. */
  readonly between: boolean;
  /** What it is asked with: minutes for all pieces and for the first alone. */
  readonly ask: {
    readonly minutes: number;
    readonly first: number;
    /** From times of this device, not from a guess. */
    readonly measured: boolean;
  } | null;
  /** The ring when the piece was good enough: its finish goes on from there. */
  readonly enoughAt: number;
  /** The splat of the piece in progress: the newest one the picture showed,
   *  without a result, and at the end the scored one. */
  readonly kept: {
    readonly step: number;
    readonly result: RunResult | null;
  } | null;
  /** Why it stopped for good. */
  readonly failure: string | null;
  /** `unproven`: the chosen file could not be written, and what the download
   *  in its place came to is not known. */
  readonly save: "idle" | "saving" | "saved" | "unproven" | "failed";
  readonly export: LiveExport;
  /** Minutes in which the finished splat can be made sharper; null where it
   *  cannot: its photos are gone, or its longer plan is done. */
  readonly offer: number | null;
  /** The longer run that makes the first splat sharper, and what became of it;
   *  null before it. */
  readonly sharper: {
    /** The step it began at. */
    readonly from: number;
    /** The splat that `kept`, `save` and `enough` tell of, and that the picture
     *  shows once the run is over. */
    readonly shows: "first" | "sharper";
    /** The same of the other one. */
    readonly other: Side;
  } | null;
  /** The sharper splat could not be put in the picture the last time; without
   *  `sharper` the storage names one that could not be read. */
  readonly unseen: boolean;
  /** The first one could not be put in the picture the last time. */
  readonly firstUnseen: boolean;
}
/** One of the two splats, as the page calls it. */
export type Which = NonNullable<LiveState["sharper"]>["shows"];
/** What is known of one of them. */
interface Side {
  readonly kept: NonNullable<LiveState["kept"]>;
  readonly save: LiveState["save"];
  readonly enough: boolean;
}

const initialLiveState: LiveState = {
  ...{ scan: null, open: "run", sorting: false },
  ...{ walk: null, walks: false, walkFailed: false },
  ar: { status: "off", early: false, part: 0, left: 0, since: 0, results: [] },
  phase: "start",
  ...{ earlier: "none", back: null, stopped: 0 },
  ...{ unkept: false, stored: false },
  ...{ gpu: "probing", scans: "asking" },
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
  ...{ pieces: 0, goal: 1, piece: 1, finished: [], leftOut: [] },
  ...{ between: false, ask: null, enoughAt: 0 },
  kept: null,
  failure: null,
  save: "idle",
  export: { status: "closed" },
  ...{ offer: null, sharper: null, unseen: false, firstUnseen: false },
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
    probed(s, a: PayloadAction<GpuProbe["kind"]>) {
      s.gpu = a.payload;
    },
    /** The browser said whether it has AR. */
    scanAsked(s, a: PayloadAction<boolean>) {
      s.scans = a.payload ? "here" : "elsewhere";
    },
    /** A file was chosen or dropped; `scan`: it is one of this phone, which
     *  may also follow a run that is saved. */
    sortingStarted(s, a: PayloadAction<"scan" | undefined>) {
      if (!canOpen(s) && (a.payload !== "scan" || !canTakeScan(s))) return;
      s.sorting = true;
      s.refusal = null;
    },
    /** Its kind is known: a saved splat is in the picture from now on. */
    sorted(s, a: PayloadAction<"recording" | "saved">) {
      if (!s.sorting) return;
      s.sorting = false;
      s.open = a.payload === "saved" ? "saved" : "run";
    },
    /** It cannot be opened, or not here. What is there stays. */
    turnedAway(s, a: PayloadAction<Refusal>) {
      if (!s.sorting) return;
      s.sorting = false;
      s.refusal = { ...a.payload, body: [...a.payload.body] };
    },
    /** What is finished has a line of this many metres, or none. */
    walkOffered(s, { payload: lengthM }: PayloadAction<number | null>) {
      const atM = Math.min(s.walk?.atM ?? 0, lengthM ?? 0);
      s.walk = lengthM === null ? null : { lengthM, atM };
      s.walkFailed = false;
    },
    walkEntered(s) {
      if (!canWalk(s)) return;
      s.walks = true;
      s.walkFailed = false;
    },
    /** The run's own picture is there again. `atM`: where the line goes on. */
    walkLeft(s, a: PayloadAction<{ atM: number; failed: boolean }>) {
      s.walks = false;
      s.walkFailed = a.payload.failed;
      if (s.walk !== null) s.walk.atM = a.payload.atM;
    },
    /** The saved splat was left: the run is there again. */
    savedClosed(s) {
      s.open = "run";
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
        /** It is in a file. */
        saved?: boolean;
        /** There is a sharper one that could not be read or shown. */
        unread?: boolean;
        /** This one could not be shown. */
        unshown?: boolean;
        stopped: number;
        scan?: string | undefined;
        pieces?: number | undefined;
        /** Without them it is a run of one piece. */
        goal?: number;
        piece?: number;
        /** The one in the picture among them where it is over. */
        finished?: readonly number[];
        leftOut?: readonly number[];
        /** The newest splat of a longer run beside it, with that one's end. */
        sharper?: {
          step: number;
          until: number;
          over: RunOver;
          result: RunResult | null;
          saved?: boolean;
          /** Which of the two is in the picture. */
          shows: Which;
        };
      }>,
    ) {
      if (s.phase !== "start" || s.earlier !== "opening") return;
      const { step, until, over, result, stopped, sharper } = a.payload;
      s.scan = a.payload.scan ?? null;
      s.step = step;
      s.earlier = "none";
      s.shows = "splat";
      s.kept = { step, result };
      s.until = Math.max(step, until);
      s.stopped = stopped;
      s.stored = true;
      s.pieces = a.payload.pieces ?? 1;
      s.goal = a.payload.goal ?? 1;
      s.piece = a.payload.piece ?? 1;
      s.finished = [...(a.payload.finished ?? (over === null ? [] : [1]))];
      s.leftOut = [...(a.payload.leftOut ?? [])];
      s.enough = over === "enough";
      s.unseen = a.payload.unread === true;
      s.firstUnseen = a.payload.unshown === true;
      const goesOn = sharper?.over === null && sharper.shows === "sharper";
      if (sharper === undefined) {
        if (over !== null && a.payload.saved === true) s.save = "saved";
      } else {
        const first: Side = {
          ...{ kept: { step, result }, enough: s.enough },
          save: a.payload.saved === true ? "saved" : "idle",
        };
        s.sharper = { from: step, shows: "sharper", other: first };
        s.kept = { step: sharper.step, result: sharper.result };
        s.step = sharper.step;
        s.until = sharper.until;
        s.enough = sharper.over === "enough";
        if (goesOn) s.finished = [];
        if (sharper.saved === true) s.save = "saved";
        if (sharper.shows === "first") turnOver(s);
      }
      const waits =
        goesOn ||
        (sharper === undefined && over === null) ||
        nextPiece(s) !== null;
      s.between = waits && over !== null && sharper === undefined;
      s.back = waits ? "stopped" : "over";
      s.phase = waits ? "returned" : "ended";
    },
    /** "Go on": the photos and the card are made ready again. */
    wentOn(s) {
      if (s.phase !== "returned" || !canTrain(s) || s.save === "saving") return;
      if (s.between) return turnToNext(s);
      s.save = "idle";
      s.refusal = null;
      s.phase = "preparing";
      s.stage = "photos";
      s.stageDone = 0;
    },
    /** Whether the newest stored splat outlives a crash. */
    keptChanged(s, a: PayloadAction<boolean>) {
      s.unkept = !a.payload;
      // A late word of a run that is saved and let go.
      if (!isLetGo(s)) s.stored ||= a.payload;
    },
    /** A recording was chosen, or a scan of this phone. */
    opening(s, a: PayloadAction<{ scan?: string | undefined } | undefined>) {
      const scan = a.payload?.scan ?? null;
      // Until it is known whether a splat was left here, nothing may take its
      // place unseen.
      if (s.earlier === "looking" || s.earlier === "opening") return;
      const follows = scan !== null && canStartNext(s);
      if (follows || (scan === null ? canReplace(s) : canLetGo(s))) {
        const { gpu, scans, ar } = s;
        Object.assign(s, {
          ...{ ...initialLiveState, gpu, scans, ar },
          earlier: s.stored ? "left" : "none",
        });
      }
      if (s.phase !== "start") return;
      s.scan = scan;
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
      s.pieces = s.goal = a.payload.pieces;
    },
    /** The walk was read: how many of its pieces are made is asked for. */
    asked(s, a: PayloadAction<NonNullable<LiveState["ask"]>>) {
      if (s.phase !== "preparing" || s.pieces < 2) return;
      s.phase = "asking";
      s.ask = a.payload;
    },
    chosen(s, a: PayloadAction<"all" | "first">) {
      if (s.phase !== "asking") return;
      s.phase = "preparing";
      s.ask = null;
      s.goal = a.payload === "all" ? s.pieces : 1;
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
      if (s.shows === "nothing" || s.phase === "preparing") s.shows = "photo";
    },
    /** The splat of `step` is in the picture; the start splats have step 0. */
    splatShown(s, a: PayloadAction<number>) {
      s.shows = "splat";
      // A late one of the longer run is none of the first splat's.
      if (s.sharper?.shows === "first") return;
      // What a run ended with stays: a late one of it is none to save.
      if (s.finished.includes(s.piece) || a.payload <= (s.kept?.step ?? 0))
        return;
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
      // A file on its way must not be told of as one of a later moment.
      if (s.phase !== "paused" || s.save === "saving") return;
      if (s.between) return turnToNext(s);
      s.save = "idle";
      s.phase = "training";
    },
    /** "Good enough": only once it is paused, and for good. A piece that came
     *  back ends as it is: calculating may be what had stopped it. */
    goodEnough(s) {
      if (s.save === "saving" || s.between) return;
      s.refusal = null;
      if (s.phase === "returned") {
        s.finished.push(s.piece);
        s.enough = true;
        // The longer run ends here, and the first splat is what was asked for.
        if (s.sharper !== null) turnOver(s);
        if (nextPiece(s) !== null && canTrain(s)) return turnToNext(s);
        s.phase = "ended";
        // The first splat can be in a file already.
        if (s.sharper === null) s.save = "idle";
      }
      if (s.phase !== "paused") return;
      s.enoughAt = ofPiece(s);
      s.save = "idle";
      s.phase = "finishing";
      s.enough = true;
      s.minutes = null;
      s.from = s.step;
      // Never past the plan's end; a run without one (AR is measured) is past
      // it already.
      const end = s.until >= s.step ? s.until : Infinity;
      s.until = Math.min(end, s.step + FINISH_STEPS);
    },
    /** The piece is over, by itself or after the finish. */
    ended(s, a: PayloadAction<RunResult>) {
      if (!works(s)) return;
      s.finished.push(s.piece);
      s.kept = { step: a.payload.step, result: a.payload };
      afterPiece(s);
      // The first splat stays the shown one unless the longer run paid.
      const first = s.sharper?.other.kept.result ?? null;
      if (s.sharper !== null && !isBetter(a.payload, first)) turnOver(s);
    },
    /** The piece stopped; of a run of several the others go on. What it had to
     *  show stays as it is. */
    leftOut(s, a: PayloadAction<string>) {
      if (!works(s)) return;
      if (s.kept !== null) {
        s.finished.push(s.piece);
        return afterPiece(s);
      }
      s.leftOut.push(s.piece);
      s.kept = null;
      afterPiece(s);
      if (s.phase !== "ended" || s.finished.length > 0) return;
      s.phase = "failed";
      s.failure = a.payload;
    },
    /** How long it would take to make the finished splat sharper; null where it
     *  cannot be done. */
    sharpenOffered(s, a: PayloadAction<number | null>) {
      s.offer = a.payload;
    },
    /** "Make it sharper": the finished run goes on to `until`. The first splat
     *  stays beside it. */
    sharpened(s, a: PayloadAction<{ until: number }>) {
      if (!canSharpen(s) || s.kept === null) return;
      if (s.sharper === null) {
        const { step } = s.kept;
        const first: Side = { kept: s.kept, save: s.save, enough: s.enough };
        s.sharper = { from: step, shows: "sharper", other: first };
      } else if (s.sharper.shows === "first") turnOver(s);
      Object.assign(s, {
        ...{ phase: "preparing", stage: "photos", stageDone: 0, minutes: null },
        ...{ step: s.kept.step, from: 0, until: a.payload.until },
        ...{ finished: [], offer: null, enough: false, failure: null },
        ...{ save: "idle", export: { status: "closed" }, refusal: null },
        ...{ walkFailed: false, stopped: 0 },
        ...{ unseen: false, firstUnseen: false },
      });
    },
    /** Whether one of two splats could be put in the picture. */
    splatSeen(
      s,
      {
        payload: { which, seen },
      }: PayloadAction<{
        which: Which;
        seen: boolean;
      }>,
    ) {
      if (which === "first") s.firstUnseen = !seen;
      else if (s.sharper !== null) s.unseen = !seen;
    },
    /** The longer run stopped: the first splat is there again, and what the
     *  longer one had to show stays beside it. */
    sharperFailed(s, a: PayloadAction<string>) {
      if (s.sharper === null || isOver(s)) return;
      const { other } = s.sharper;
      const nothing = (s.kept?.step ?? 0) <= other.kept.step;
      turnOver(s);
      if (nothing) s.sharper = null;
      s.finished = [s.piece];
      s.phase = "ended";
      s.failure = a.payload;
      s.export = { status: "closed" };
    },
    /** The picture turns to the other one of the two splats. */
    switched(s) {
      if (!canSwitch(s)) return;
      turnOver(s);
      if (s.phase === "ended") s.failure = null;
      s.walkFailed = false;
      s.export = { status: "closed" };
    },
    /** The run is over for good; what was kept can still be saved. */
    failed(s, a: PayloadAction<string>) {
      s.phase = "failed";
      s.failure = a.payload;
    },
    saveChanged(s, a: PayloadAction<LiveState["save"]>) {
      if (!canSave(s)) return;
      // What a save came to is news only of the one that still runs.
      if (a.payload !== "saving" && s.save !== "saving") return;
      if (a.payload === "saving") {
        if (busyExport(s)) return;
        s.export = { status: "closed" };
        s.refusal = null;
        s.walkFailed = false;
        if (s.phase === "ended") s.failure = null;
      }
      s.save = a.payload;
      if (isLetGo(s)) s.stored = false;
    },
    /** "Export splat": its files are made, for their sizes. */
    exportOpened(s) {
      if (!isOver(s) || !canSave(s) || s.save === "saving") return;
      if (busyExport(s)) return;
      s.refusal = null;
      s.walkFailed = false;
      if (s.phase === "ended") s.failure = null;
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

type Draft = { -readonly [K in keyof LiveState]: LiveState[K] } & {
  finished: number[];
  leftOut: number[];
};

/** The other one of the two splats is the one that is told of. */
function turnOver(s: Draft): void {
  if (s.sharper === null || s.kept === null) return;
  const { from, shows, other } = s.sharper;
  const { kept, save, enough } = s;
  s.sharper = {
    ...{ from, shows: shows === "first" ? "sharper" : "first" },
    other: { kept, save, enough },
  };
  Object.assign(s, other);
}

/** Whether a worker may be busy with the piece in progress. */
const works = (s: Pick<LiveState, "phase" | "between">): boolean =>
  !s.between &&
  // One that came back past the end of its plan makes no step, and one can end
  // by itself just as the person pauses it.
  ["preparing", "training", "paused", "finishing"].includes(s.phase);

/** The next piece begins: nothing of the one before is left in the state but
 *  its number. */
function turnToNext(s: Draft): void {
  const next = nextPiece(s);
  if (next === null) return;
  s.piece = next;
  Object.assign(s, {
    ...{ phase: "preparing", stage: "photos", stageDone: 0 },
    ...{ step: 0, from: 0, until: 0, kept: null, enough: false },
    ...{ between: false, save: "idle", export: { status: "closed" } },
  });
}

/** What follows a piece that is over: the next one, once nobody holds it, or
 *  the end. */
function afterPiece(s: Draft): void {
  if (nextPiece(s) === null) {
    s.phase = "ended";
    s.save = "idle";
    s.export = { status: "closed" };
  } else if (s.phase === "paused") s.between = true;
  else turnToNext(s);
}

function refuse(
  s: {
    phase: LiveState["phase"];
    scan: LiveState["scan"];
    refusal: Refusal | null;
    readonly back: LiveState["back"];
  },
  refusal: Refusal,
): void {
  // A splat that came back needs no such card to be looked at and saved.
  if (s.back === null) {
    s.phase = "start";
    s.scan = null;
  }
  s.refusal = refusal;
}

export const liveActions = liveSlice.actions;
export const liveReducer = liveSlice.reducer;

/** The number of the next piece to make, or null once all are over. */
export function nextPiece(
  s: Pick<LiveState, "goal" | "finished" | "leftOut">,
): number | null {
  for (let n = 1; n <= s.goal; n++)
    if (!s.finished.includes(n) && !s.leftOut.includes(n)) return n;
  return null;
}

/** Whether the browser has a graphics card for the training, as far as is
 *  known. */
export const canTrain = (s: Pick<LiveState, "gpu">): boolean =>
  s.gpu !== "no-webgpu" && s.gpu !== "no-adapter";

/** What is known of the first splat; without a sharper one it is the only one. */
const firstOf = (s: LiveState): Pick<LiveState, "save" | "enough"> =>
  s.sharper === null || s.sharper.shows === "first" ? s : s.sharper.other;
/** Whether the first splat outlives a page that dies: it is in a file, or
 *  stored. */
const isFirstSafe = (s: LiveState): boolean =>
  firstOf(s).save === "saved" || (s.stored && !s.unkept);
/** Whether the first run was ended by hand: its later steps, the slower ones,
 *  were never measured. */
export const wasCutShort = (s: LiveState): boolean => firstOf(s).enough;
const couldSharpen = (s: LiveState): boolean =>
  s.phase === "ended" && s.offer !== null && canTrain(s);
/** Whether the finished splat can be made sharper now: only with a first one
 *  that is safe. */
export const canSharpen = (s: LiveState): boolean =>
  couldSharpen(s) && isFirstSafe(s) && isIdle(s);
/** Whether it can be once the first splat is saved. Not promised of a run that
 *  came back: its photos can go with the save. */
export const sharpensOnceSaved = (s: LiveState): boolean =>
  couldSharpen(s) && !isFirstSafe(s) && s.back === null;
/** Whether the picture can turn from one of the two splats to the other. */
export const canSwitch = (s: LiveState): boolean =>
  isOver(s) && s.sharper !== null && isIdle(s);
/** Nothing is on its way that another splat would mix up. */
const isIdle = (s: LiveState): boolean =>
  !s.sorting && s.save !== "saving" && !busyExport(s);

/** Whether the longer run gave a better splat: a higher score on the held-out
 *  photos. Without both scores nobody can say so. */
function isBetter(longer: RunResult | null, first: RunResult | null): boolean {
  const [its, was] = [longer?.heldOutDb ?? null, first?.heldOutDb ?? null];
  return its !== null && was !== null && its > was;
}
/** Whether the longer run is over with a score to speak of, and did not pay. */
export function didNotPay(s: LiveState): boolean {
  if (s.sharper === null || !isOver(s)) return false;
  const [shown, other] = [s.kept?.result ?? null, s.sharper.other.kept.result];
  const [longer, first] =
    s.sharper.shows === "sharper" ? [shown, other] : [other, shown];
  return longer !== null && !isBetter(longer, first);
}

interface Returned {
  readonly result: RunResult | null;
  readonly saved?: boolean;
}
/** Which of two splats of an earlier visit comes into the picture: the longer
 *  run's while it can go on, then one that is alone in no file yet, else the
 *  better one. */
export function showsAtReturn(
  first: Returned,
  sharper: Returned & { readonly over: RunOver },
): Which {
  if (sharper.over === null) return "sharper";
  if ((sharper.saved === true) !== (first.saved === true))
    return sharper.saved === true ? "first" : "sharper";
  return isBetter(sharper.result, first.result) ? "sharper" : "first";
}

/** The one the picture does not show. */
export const otherOf = (which: Which): Which =>
  which === "first" ? "sharper" : "first";
/** The splats of the run that are in no file for sure, the shown one first.
 *  One that nothing was made sharper of counts as the first; a sharper one that
 *  could not be read is there all the same. */
export function unsaved(
  s: Pick<LiveState, "save" | "sharper" | "unseen">,
): readonly Which[] {
  const shows = s.sharper?.shows ?? "first";
  const isLeft =
    s.sharper === null ? s.unseen : s.sharper.other.save !== "saved";
  return [
    ...(s.save === "saved" ? [] : [shows]),
    ...(isLeft ? [otherOf(shows)] : []),
  ];
}

/** Whether all of the run is in files and nothing of it is left to make, so
 *  that the storage lets go of it. */
const isLetGo = (s: LiveState): boolean =>
  isOver(s) &&
  unsaved(s).length === 0 &&
  (s.goal === 1 || nextPiece(s) === null);

/** Whether another recording may take the place of a run that came back: not
 *  once it went on, nor while it is saved or exported, nor once the storage let
 *  go of it. */
export const canReplace = (
  s: Pick<
    LiveState,
    "phase" | "back" | "save" | "export" | "sharper" | "unseen" | "stored"
  >,
): boolean =>
  (s.phase === "returned" && s.save !== "saving") ||
  (s.phase === "ended" &&
    s.back === "over" &&
    s.save !== "saving" &&
    // All of it can be noted as saved, and still be stored.
    (unsaved(s).length > 0 || s.stored) &&
    !busyExport(s));

/** Whether a scan of this phone may take the place of the run at a tap that
 *  says so, though a splat may be in no file: also of one of this visit once a
 *  save came to nothing certain, or saved one of two splats alone. */
export const canLetGo = (
  s: Pick<
    LiveState,
    "phase" | "back" | "save" | "export" | "sharper" | "unseen" | "stored"
  >,
): boolean =>
  // Once all of it is in files the scan needs no such word (`canStartNext`).
  (canReplace(s) && (!isOver(s) || unsaved(s).length > 0)) ||
  (isOver(s) &&
    s.save !== "saving" &&
    [s.save, s.sharper?.other.save].some(
      (save) => save === "unproven" || save === "saved",
    ) &&
    unsaved(s).length > 0 &&
    !busyExport(s));

/** Whether a scan of this phone may follow the run: once all of it is in a
 *  file. */
export const canStartNext = (
  s: Pick<
    LiveState,
    | "phase"
    | "save"
    | "export"
    | "goal"
    | "finished"
    | "leftOut"
    | "sharper"
    | "unseen"
  >,
): boolean =>
  isOver(s) &&
  unsaved(s).length === 0 &&
  !busyExport(s) &&
  // The pieces that a failure kept from being made can still be.
  (s.phase === "ended" || s.goal === 1 || nextPiece(s) === null);

/** Whether a scan of this phone may be opened beside the run. */
export const canTakeScan = (s: LiveState): boolean =>
  canStartNext(s) || canLetGo(s);

/** Whether a file can be chosen now: not beside a run, nor before it is known
 *  what an earlier visit left. */
export const canOpen = (s: LiveState): boolean =>
  !s.sorting &&
  s.earlier !== "looking" &&
  s.earlier !== "opening" &&
  (s.open === "saved" || s.phase === "start" || canReplace(s));

/** Whether AR starts or runs. */
export const busyAr = (s: Pick<LiveState, "ar">): boolean =>
  s.ar.status === "starting" || s.ar.status === "running";

/** Whether the run is over. */
export const isOver = (s: Pick<LiveState, "phase">): boolean =>
  s.phase === "ended" || s.phase === "failed";

/** Whether there is something to save: all of it once the run is over, and
 *  while it is held the pieces that are finished. */
export const canSave = (
  s: Pick<LiveState, "kept" | "phase" | "finished">,
): boolean =>
  isOver(s)
    ? s.kept !== null || s.finished.length > 0
    : (s.phase === "paused" || s.phase === "returned") && s.finished.length > 0;

/** Whether one can walk through what is finished: not while it calculates. */
export const canWalk = (s: LiveState): boolean =>
  s.open === "run" && s.walk !== null && canSave(s);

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

/** 0 to 1 of what comes before the piece's first step. */
export function preparedOf(
  s: Pick<LiveState, "phase" | "stage" | "stageDone">,
): number {
  if (s.phase !== "preparing") return 0;
  // The recording is still being read: the photos' own stage begins later.
  if (s.stage === "photos" && s.stageDone === 0) return 0;
  const [from, to] = STAGES[s.stage];
  return from + (to - from) * s.stageDone;
}

/** 0 to 1 of the piece in progress. */
function ofPiece(s: LiveState): number {
  if (s.phase === "finishing") {
    const done =
      s.until > s.from ? share((s.step - s.from) / (s.until - s.from)) : 1;
    // Of one piece alone the finish has the ring to itself.
    const from = s.goal > 1 ? s.enoughAt : 0;
    return from + (1 - from) * done;
  }
  // A longer run has the ring to itself, from the step it began at.
  const began = s.sharper?.from ?? 0;
  if (s.step > began)
    return (
      PREPARED + (1 - PREPARED) * share((s.step - began) / (s.until - began))
    );
  return PREPARED * preparedOf(s);
}

/** 0 to 1 of the ring: all pieces that are made. */
export function progressOf(s: LiveState): number {
  if (s.phase === "ended") return 1;
  const over = s.finished.length + s.leftOut.length;
  return share((over + (s.between ? 0 : ofPiece(s))) / s.goal);
}
