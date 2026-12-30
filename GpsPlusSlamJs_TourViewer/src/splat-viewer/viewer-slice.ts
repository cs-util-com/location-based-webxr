/**
 * The splat viewer's state: the open file and its stretches, where on the
 * walk the person is, whether they walk by themselves, where they look aside
 * and what leap is under way. The rules live here: nobody stands where
 * nothing was walked or nothing can be shown, and a gap is only ever crossed
 * by a leap. Splats, camera, line and gestures stay outside.
 *
 * @see viewer-slice.ts.md
 */

import {
  createSlice,
  type Draft,
  isAnyOf,
  type PayloadAction,
} from "@reduxjs/toolkit";
import { MathUtils } from "three";

import {
  type PackageStretch,
  stretchAt,
} from "../splat-view/splat-package-format.js";
import {
  splatViewActions,
  splatViewReducer,
  type SplatViewState,
} from "../splat-view/splat-view-slice.js";
import { stretchesToHold } from "./near-stretches.js";
import { lookOf, type Look, type TroubleKind } from "./viewer-words.js";
import type { PathPose, Span } from "./walk-path.js";

const { clamp } = MathUtils;

/** What a person sees instead of the line's own view. */
interface Aside {
  /** Radians away from where the camera looked, positive to the left. */
  readonly yaw: number;
  /** Radians, positive upwards. */
  readonly pitch: number;
  /** Metres beside the line, positive to the right. */
  readonly side: number;
}

/** A way to move freely: the left thumb moves and the right one looks, one
 *  finger looks and glides, or the place is turned in the hand. */
export type FreeWay = "thumbs" | "glide" | "turn";

/** Somebody has left the walked line. */
export interface Free {
  readonly way: FreeWay;
  /** Where they want to be; the camera eases after it. */
  readonly view: PathPose;
  /** Metres ahead to the point the place is turned round. */
  readonly pivotM: number;
  /** They have used this way for a while: its hint goes. */
  readonly learnt: boolean;
}

export interface ViewerState {
  readonly view: SplatViewState;
  readonly fileName: string;
  /** The file's stretches along the walk. */
  readonly stretches: readonly PackageStretch[];
  /** The unbroken pieces of the walked line; null when the file has none to
   *  walk on, and each stretch is looked at from outside. */
  readonly pieces: readonly Span[] | null;
  readonly lineDamaged: boolean;
  readonly trouble: TroubleKind | null;
  /** The most stretches held at once. */
  readonly keep: number;
  /** A frame held the stretch stood in: the page can be shown. */
  readonly seen: boolean;
  /** Where on the walk the person wants to be; the camera eases after it. */
  readonly atM: number;
  readonly walking: boolean;
  /** Metres pushed against the end of a piece. */
  readonly push: number;
  readonly aside: Aside;
  /** 0 on the walk, 1 high above it. */
  readonly lift: number;
  /** Without a line: how near to the stretch, 1 for all of it in view. */
  readonly near: number;
  /** A leap to another place, behind a cover: not a flight, because rushing
   *  past everything in between makes people dizzy. */
  readonly leap: {
    readonly toM: number;
    readonly thenWalk: boolean;
    /** The cover is closed and the person is there. */
    readonly there: boolean;
  } | null;
  /** Null on the walk. */
  readonly free: Free | null;
  /** The way they chose last. */
  readonly way: FreeWay;
  readonly card: boolean;
  /** What the person has done once: it is not explained again. */
  readonly knows: { readonly move: boolean; readonly rise: boolean };
}

export const initialViewerState = (keep: number): ViewerState => ({
  view: { file: null, stretches: [] },
  fileName: "",
  stretches: [],
  pieces: null,
  lineDamaged: false,
  trouble: null,
  keep,
  seen: false,
  atM: 0,
  walking: false,
  push: 0,
  aside: { yaw: 0, pitch: 0, side: 0 },
  lift: 0,
  near: 1,
  leap: null,
  free: null,
  way: "thumbs",
  card: false,
  knows: { move: false, rise: false },
});

/** One step aside, metres: further off the picture falls apart. */
export const SIDE_STEP_M = 0.7;
const MOST_PITCH = 0.75;
/** Pushed this far (m) against the end of a piece, the walk goes on beyond
 *  the gap. */
const PUSH_M = 0.8;
/** Kept from the end before a stretch that cannot be shown, metres. */
const EDGE_M = 0.2;
/** A shorter piece is skipped when its stretch has a longer one. */
const SHORT_M = 0.5;
/** Nearer than this a place pointed at is walked to, not leapt to. */
const WALKABLE_M = 8;
/** How much nearer than all of a stretch one can come, and how much farther. */
const NEAR = { min: 0.6, max: 6 };

const LEVEL: Aside = { yaw: 0, pitch: 0, side: 0 };

/* ---------- where one can stand ---------- */

const statusOf = (s: ViewerState, number: number) =>
  s.view.stretches.find((v) => v.number === number)?.status;

/** Whether the stretch can be shown, now or once it is loaded. */
const canShow = (s: ViewerState, stretch: PackageStretch): boolean =>
  stretch.splat !== null && statusOf(s, stretch.number) !== "refused";

export const shownStretches = (s: ViewerState): PackageStretch[] =>
  s.stretches.filter((stretch) => canShow(s, stretch));

const middleOf = ({ fromM, toM }: Span): number => (fromM + toM) / 2;

/** The file's metres are rounded to this. */
const ROUNDED_M = 0.01;
/** Metres that are no gap, for that. */
const SAME_M = 0.05;

/** Whether `b` goes on where `a` ends. */
const goesOn = (a: Span, b: Span): boolean => b.fromM - a.toM < SAME_M;

/** Where two parts meet at the same metre it is the next one's alone, as it
 *  is for the camera (`walk-path.ts`): nobody can stand in both. */
const apart = (runs: readonly Span[]): Span[] =>
  runs.flatMap(({ fromM, toM }, i) => {
    const next = runs[i + 1]?.fromM ?? Infinity;
    const end = toM < next ? toM : next - ROUNDED_M;
    return end >= fromM ? [{ fromM, toM: end }] : [];
  });

/** The parts of the walk somebody can stand on, along the walk; without a
 *  line the middle of each stretch, a place to look at it from outside. */
export function runsOf(s: ViewerState): Span[] {
  const usable = shownStretches(s);
  if (s.pieces === null) {
    return usable.map((u) => ({ fromM: middleOf(u), toM: middleOf(u) }));
  }
  const covers: Span[] = [];
  for (const { fromM, toM } of usable) {
    const last = covers.at(-1);
    if (last !== undefined && goesOn(last, { fromM, toM })) {
      covers[covers.length - 1] = {
        fromM: last.fromM,
        toM: Math.max(last.toM, toM),
      };
    } else covers.push({ fromM, toM });
  }
  const walkEnd = s.stretches.at(-1)?.toM ?? 0;
  const runs = s.pieces.flatMap((piece) =>
    covers.flatMap((cover) => {
      const fromM = Math.max(piece.fromM, cover.fromM);
      // The metre at the end is the next stretch's, which cannot be shown.
      const end = cover.toM < walkEnd ? cover.toM - EDGE_M : cover.toM;
      const toM = Math.min(piece.toM, end);
      return toM >= fromM ? [{ fromM, toM }] : [];
    }),
  );
  const long = runs.filter((r) => r.toM - r.fromM >= SHORT_M);
  const stretchOf = (r: Span) => stretchAt(r.fromM, usable);
  return apart(
    runs.filter(
      (r) =>
        long.includes(r) || !long.some((l) => stretchOf(l) === stretchOf(r)),
    ),
  );
}

/** The place nearest to `atM` where somebody can stand; null for none. */
function nearestPlace(runs: readonly Span[], atM: number): number | null {
  const places = runs.map((r) => clamp(atM, r.fromM, r.toM));
  return places.reduce<number | null>(
    (best, p) =>
      best === null || Math.abs(p - atM) < Math.abs(best - atM) ? p : best,
    null,
  );
}

const runAt = (runs: readonly Span[], atM: number): number =>
  runs.findIndex((r) => r.fromM <= atM && atM <= r.toM);

/** The stretch the person stands in. */
export const hereOf = (s: ViewerState): PackageStretch | undefined =>
  stretchAt(s.atM, shownStretches(s));

const isLoaded = (s: ViewerState, stretch: PackageStretch): boolean =>
  statusOf(s, stretch.number) === "loaded";

/** The numbers of the stretches to hold now, the first to load first. */
export function heldAt(s: ViewerState): number[] {
  const usable = shownStretches(s);
  const loaded = usable.filter((x) => isLoaded(s, x)).map((x) => x.number);
  return stretchesToHold(usable, s.atM, s.keep, loaded);
}

/** Whether the next stretch in this direction that is not loaded will be,
 *  while the person stays where they are. One there is no room for comes only
 *  once they are there. */
export function isComing(s: ViewerState, direction: 1 | -1): boolean {
  const usable = shownStretches(s);
  const here = usable.findIndex((x) => x === hereOf(s));
  const way =
    direction === 1 ? usable.slice(here) : usable.slice(0, here + 1).reverse();
  const next = way.find((x) => !isLoaded(s, x));
  return next !== undefined && heldAt(s).includes(next.number);
}

/** How far the person can walk now: the piece they are on, as far as its
 *  stretches are loaded. */
export function reachOf(s: ViewerState): Span {
  const run = runsOf(s).find((r) => r.fromM <= s.atM && s.atM <= r.toM);
  const usable = shownStretches(s);
  const here = hereOf(s);
  const at = usable.findIndex((u) => u === here);
  const stay = { fromM: s.atM, toM: s.atM };
  const loaded = (i: number): boolean => {
    const stretch = usable[i];
    return stretch !== undefined && isLoaded(s, stretch);
  };
  if (run === undefined || here === undefined || !loaded(at)) return stay;
  let [first, last] = [at, at];
  while (loaded(first - 1)) first--;
  while (loaded(last + 1)) last++;
  const from = usable[first]?.fromM ?? s.atM;
  // At its last metre one would stand in the next one, which is not there.
  const to = (usable[last]?.toM ?? s.atM) - (last + 1 in usable ? EDGE_M : 0);
  return {
    fromM: Math.min(s.atM, Math.max(run.fromM, from)),
    toM: Math.max(s.atM, Math.min(run.toM, to)),
  };
}

/** What lies past the end of the piece the person is on, in one direction. */
export interface Beyond {
  /** Where the walk goes on. */
  readonly toM: number;
  /** Metres that cannot be shown on the way; 0 when the walk only jumps. */
  readonly missingM: number;
  /** How many of them are in the file, but could not be opened here. */
  readonly refusedM: number;
}

export function beyond(s: ViewerState, direction: 1 | -1): Beyond | null {
  const runs = runsOf(s);
  const at = runAt(runs, s.atM);
  const [here, next] = [runs[at], runs[at + direction]];
  if (here === undefined || next === undefined) return null;
  const [low, high] =
    direction === 1 ? [here.toM, next.fromM] : [next.toM, here.fromM];
  // A stretch that was left out of the file is not even listed, so what
  // counts is what the ones that can be shown do not cover.
  const within = (stretches: readonly Span[]): number =>
    stretches.reduce(
      (sum, x) =>
        sum + Math.max(0, Math.min(x.toM, high) - Math.max(x.fromM, low)),
      0,
    );
  const missing = high - low - within(shownStretches(s));
  return {
    toM: direction === 1 ? next.fromM : next.toM,
    missingM: missing < SAME_M ? 0 : missing,
    refusedM: within(s.stretches.filter((x) => lookAt(s, x) === "refused")),
  };
}

/** Whether the person stands where the piece they are on ends. */
const atRunEnd = (s: ViewerState): boolean => {
  const runs = runsOf(s);
  const run = runs[runAt(runs, s.atM)];
  return run !== undefined && s.atM > run.toM - 0.3;
};

/** Whether the walk has no more to show ahead. */
export const isAtEnd = (s: ViewerState): boolean =>
  atRunEnd(s) && beyond(s, 1) === null;

/** Whether the person walks by themselves, now or again after the leap under
 *  way. */
export const goesByItself = (s: ViewerState): boolean =>
  s.walking || s.leap?.thenWalk === true;

/* ---------- what the page shows ---------- */

type Phase = "empty" | "opening" | "trouble" | "view";

export function phaseOf(s: ViewerState): Phase {
  if (s.trouble !== null) return "trouble";
  if (s.view.file === null) return "empty";
  return s.seen ? "view" : "opening";
}

export const lookAt = (s: ViewerState, stretch: PackageStretch): Look =>
  lookOf(stretch, canShow(s, stretch));

/** The metres the line at the bottom spans. Its marks, its dot and a tap on it
 *  all go by this one scale. */
export function scaleOf({ stretches }: ViewerState): {
  readonly fromM: number;
  readonly lengthM: number;
} {
  const fromM = stretches[0]?.fromM ?? 0;
  const toM = Math.max(fromM, ...stretches.map((x) => x.toM));
  return { fromM, lengthM: Math.max(0.1, toM - fromM) };
}

/** A part of the walk as the line at the bottom shows it. */
export interface StripPart extends Span {
  readonly look: Look;
  /** Not there yet, or not coming. */
  readonly status: "waiting" | "loading" | "loaded" | "refused";
}

/** The whole walk in parts: its stretches, and what is missing between. */
export function stripOf(s: ViewerState): StripPart[] {
  return s.stretches.flatMap((stretch, i) => {
    const { fromM, toM } = stretch;
    const look = lookAt(s, stretch);
    const status = statusOf(s, stretch.number) ?? "waiting";
    const part: StripPart = {
      ...{ fromM, toM, look },
      // Nobody waits for what is not in the file.
      status: look === "missing" ? "refused" : status,
    };
    const before = s.stretches[i - 1];
    if (before === undefined || goesOn(before, stretch)) return [part];
    const hole = { fromM: before.toM, toM: fromM };
    return [{ ...hole, look: "missing", status: "refused" }, part];
  });
}

/** The one main action. */
export type MainAction =
  "walk" | "ahead" | "cross" | "start" | "whole" | "next" | "back";

export function mainActionOf(s: ViewerState): MainAction | null {
  if (s.free !== null) return s.pieces === null ? "whole" : "back";
  const { yaw, pitch } = s.aside;
  if (s.pieces === null) {
    if (yaw !== 0 || pitch !== 0 || s.near !== 1) return "whole";
    if (runsOf(s).length < 2) return null;
    return beyond(s, 1) === null ? "start" : "next";
  }
  if (Math.abs(yaw) > 1 || Math.abs(pitch) > 0.55) return "ahead";
  if (isAtEnd(s)) return "start";
  return atRunEnd(s) ? "cross" : "walk";
}

/** Whether the person can move on the walk: the view is there, no leap is
 *  under way, and they have not left it. */
const canMove = (s: ViewerState): boolean =>
  phaseOf(s) === "view" && s.leap === null && s.free === null;

/* ---------- the rules ---------- */

type S = Draft<ViewerState>;

/** A step of the file or of one of its stretches. */
const pass = (s: S, action: Parameters<typeof splatViewReducer>[1]): void => {
  s.view = splatViewReducer(s.view, action) as Draft<SplatViewState>;
};

const startLeap = (s: S, toM: number, thenWalk: boolean): void => {
  s.leap = { toM, thenWalk, there: false };
  s.walking = false;
  s.push = 0;
};

/** Nobody walks by themselves any more, nor after the leap under way. */
const stand = (s: S): void => {
  s.walking = false;
  if (s.leap !== null) s.leap.thenWalk = false;
};

const lookLevel = (s: S): void => {
  s.aside = { ...LEVEL };
  s.near = 1;
};

/** After a stretch turned out to be unusable: nobody stands in it, and a
 *  file without any other one is no walk. */
function settle(s: S): void {
  let runs = runsOf(s);
  if (runs.length === 0 && s.pieces !== null) {
    // The line passes none of what is left, so it leads nowhere.
    s.pieces = null;
    s.lineDamaged = true;
    stand(s);
    runs = runsOf(s);
  }
  s.atM = nearestPlace(runs, s.atM) ?? s.atM;
  if (s.leap !== null) {
    s.leap.toM = nearestPlace(runs, s.leap.toM) ?? s.atM;
  }
}

const stretchStep = isAnyOf(
  splatViewActions.stretchLoading,
  splatViewActions.stretchLoaded,
  splatViewActions.stretchLetGo,
  splatViewActions.stretchRefused,
);

interface Opened {
  readonly file: string;
  readonly stretches: readonly PackageStretch[];
  readonly pieces: readonly Span[] | null;
  readonly lineDamaged: boolean;
  /** Start at this stretch, else at the first one there is. */
  readonly startAt: number | null;
  /** Instead: at this metre, and whether the walk goes on from there by
   *  itself. */
  readonly from?: { readonly atM: number; readonly walking: boolean };
}

const viewerSlice = createSlice({
  name: "splatViewer",
  initialState: initialViewerState(1),
  reducers: {
    /** `keep`: the most stretches held at once from now on. */
    opening(
      s,
      { payload }: PayloadAction<{ file: string; name: string; keep?: number }>,
    ) {
      const { view, ...fresh } = initialViewerState(payload.keep ?? s.keep);
      return {
        ...fresh,
        way: s.way,
        view: splatViewReducer(
          view,
          splatViewActions.fileOpening({ file: payload.file }),
        ),
        fileName: payload.name,
      };
    },
    opened(s, { payload }: PayloadAction<Opened>) {
      if (s.view.file?.id !== payload.file || s.trouble !== null) return;
      const stretches = [...payload.stretches].sort(
        (a, b) => a.fromM - b.fromM,
      );
      pass(
        s,
        splatViewActions.fileOpened({
          file: payload.file,
          stretches: stretches.map((x) => x.number),
        }),
      );
      s.stretches = stretches as Draft<PackageStretch[]>;
      s.pieces = payload.pieces as Draft<Span[]> | null;
      s.lineDamaged = payload.lineDamaged;
      settle(s);
      const start = stretches.find((x) => x.number === payload.startAt);
      const runs = runsOf(s);
      const inside = runs.filter(
        (r) =>
          start !== undefined && r.toM > start.fromM && r.fromM < start.toM,
      );
      const from = start?.fromM ?? 0;
      s.atM = nearestPlace(inside, from) ?? nearestPlace(runs, from) ?? 0;
      if (payload.from !== undefined) {
        s.atM = nearestPlace(runs, payload.from.atM) ?? s.atM;
        s.walking = payload.from.walking && s.pieces !== null;
      }
    },
    /** Something stops the page. `file` is the opening it is about. */
    stopped(
      s,
      { payload }: PayloadAction<{ file: string; kind: TroubleKind }>,
    ) {
      if (s.view.file?.id !== payload.file) return;
      s.trouble = payload.kind;
      s.walking = false;
      s.leap = null;
      s.card = false;
    },
    /** The picture is made anew after it was lost: nothing is loaded. */
    resumed(s) {
      if (s.trouble !== "lost" || s.view.file === null) return;
      const file = s.view.file.id;
      s.trouble = null;
      s.seen = false;
      // Both last only while a finger or a key holds them, and nobody heard
      // them being let go meanwhile.
      s.lift = 0;
      s.aside.side = 0;
      for (const { number } of s.view.stretches) {
        pass(s, splatViewActions.stretchLetGo({ file, number }));
      }
      for (const stretch of s.view.stretches) {
        if (stretch.status === "loading") stretch.status = "waiting";
      }
    },
    /** A frame held the stretch stood in. */
    seen(s) {
      if (s.trouble === null && s.view.file?.status === "open") s.seen = true;
    },

    /** The person moves along the walk by hand. */
    movedBy(s, { payload: metres }: PayloadAction<number>) {
      if (!canMove(s) || s.pieces === null) return;
      s.walking = false;
      s.knows.move = true;
      s.aside.side *= 0.8;
      stepBy(s, metres, false);
    },
    /** The walk goes on by itself. */
    walkedBy(s, { payload: metres }: PayloadAction<number>) {
      if (canMove(s) && s.walking) stepBy(s, metres, true);
    },
    /** To a place somebody pointed at; `leaps` for never walking there. */
    wentTo(s, { payload }: PayloadAction<{ atM: number; leaps: boolean }>) {
      if (!canMove(s)) return;
      const toM = nearestPlace(runsOf(s), payload.atM);
      if (toM === null) return;
      s.knows.move = true;
      s.walking = false;
      const { fromM, toM: end } = reachOf(s);
      const near = Math.abs(toM - s.atM) < WALKABLE_M;
      if (near && !payload.leaps && toM >= fromM && toM <= end) s.atM = toM;
      else if (toM !== s.atM) startLeap(s, toM, false);
    },
    /** The dot is dragged: as far as the piece goes. */
    draggedTo(s, { payload: atM }: PayloadAction<number>) {
      if (!canMove(s)) return;
      const { fromM, toM } = reachOf(s);
      s.walking = false;
      s.knows.move = true;
      s.atM = clamp(atM, fromM, toM);
    },
    /** A walk without gliding: the next view, `metres` on. */
    steppedOn(s, { payload: metres }: PayloadAction<number>) {
      if (!canMove(s) || !s.walking) return;
      const { toM } = reachOf(s);
      if (s.atM < toM - 0.05) {
        startLeap(s, Math.min(toM, s.atM + metres), true);
      } else stepBy(s, metres, true);
    },
    walkStarted(s) {
      if (!canMove(s) || s.pieces === null) return;
      s.walking = true;
      s.lift = 0;
      s.card = false;
      s.knows.move = true;
      lookLevel(s);
    },
    walkStopped(s) {
      stand(s);
    },
    /** The one button of a page that only plays and stops the walk: from the
     *  end it begins again, and off the walk it leads back to it. */
    playPressed(s) {
      if (s.pieces === null || s.trouble !== null) return;
      if (goesByItself(s)) return stand(s);
      if (!s.seen) {
        s.free = null;
        s.walking = true;
        return;
      }
      viewerSlice.caseReducers.wentBack(s);
      const [first] = runsOf(s);
      if (s.leap !== null) s.leap.thenWalk = true;
      else if (isAtEnd(s) && first !== undefined) {
        startLeap(s, first.fromM, true);
      } else viewerSlice.caseReducers.walkStarted(s);
    },
    /** The slider of such a page: to any place of the walk, also one that is
     *  not loaded, and from off the walk. To a far one it leaps. */
    slidTo(s, { payload: atM }: PayloadAction<number>) {
      if (s.pieces === null || s.trouble !== null) return;
      const toM = nearestPlace(runsOf(s), atM);
      if (toM === null) return;
      s.walking = false;
      s.knows.move = true;
      s.free = null;
      s.lift = 0;
      lookLevel(s);
      const { fromM, toM: end } = reachOf(s);
      const near =
        s.leap === null &&
        toM >= fromM &&
        toM <= end &&
        Math.abs(toM - s.atM) < WALKABLE_M;
      // Behind the first cover the camera is wherever the person is.
      if (near || !s.seen) s.atM = toM;
      else startLeap(s, toM, false);
    },
    /** Does what {@link mainActionOf} offers. */
    mainActionTaken(s) {
      if (s.free !== null) {
        viewerSlice.caseReducers.wentBack(s);
        return;
      }
      const action = canMove(s) ? mainActionOf(s) : null;
      if (action === "walk") viewerSlice.caseReducers.walkStarted(s);
      else if (action === "ahead" || action === "whole") lookLevel(s);
      else if (action === "cross" || action === "next") {
        const next = beyond(s, 1);
        if (next !== null) startLeap(s, next.toM, false);
      } else if (action === "start") {
        const first = runsOf(s)[0];
        if (first !== undefined) startLeap(s, first.fromM, false);
      }
    },
    /** The cover is closed: the person is there. */
    leapCovered(s) {
      if (s.leap === null || s.leap.there) return;
      s.atM = s.leap.toM;
      s.leap.there = true;
      s.lift = 0;
      lookLevel(s);
    },
    /** The picture of the new place is there: the cover opens. */
    leapEnded(s) {
      if (s.leap?.there !== true) return;
      s.walking = s.leap.thenWalk;
      s.leap = null;
    },

    turnedBy(s, { payload }: PayloadAction<{ yaw: number; pitch: number }>) {
      if (!canMove(s)) return;
      s.walking = false;
      s.knows.move = true;
      const yaw = s.aside.yaw + payload.yaw;
      s.aside.yaw =
        s.pieces === null
          ? Math.atan2(Math.sin(yaw), Math.cos(yaw))
          : clamp(yaw, -Math.PI, Math.PI);
      s.aside.pitch = clamp(
        s.aside.pitch + payload.pitch,
        -MOST_PITCH,
        MOST_PITCH,
      );
    },
    steppedAside(s, { payload: side }: PayloadAction<number>) {
      if (!canMove(s) || s.pieces === null) return;
      s.walking = false;
      s.aside.side = clamp(side, -SIDE_STEP_M, SIDE_STEP_M);
    },
    /** Without a line: nearer (above 1) or farther. */
    cameNearer(s, { payload: times }: PayloadAction<number>) {
      if (!canMove(s) || s.pieces !== null) return;
      s.knows.move = true;
      s.near = clamp(s.near * times, NEAR.min, NEAR.max);
    },
    rose(s, { payload: lift }: PayloadAction<number>) {
      if (!canMove(s) || s.pieces === null) return;
      s.walking = false;
      s.lift = clamp(lift, 0, 1);
      if (s.lift > 0.5) s.knows.rise = true;
    },
    /** One action out of everything: level, down, standing still. */
    cameBack(s) {
      stand(s);
      s.lift = 0;
      s.card = false;
      lookLevel(s);
    },
    /** Off the walk, from the view there is. */
    freed(s, { payload }: PayloadAction<{ view: PathPose; pivotM: number }>) {
      if (!canMove(s)) return;
      s.walking = false;
      s.push = 0;
      s.lift = 0;
      s.card = false;
      s.free = { ...payload, way: s.way, learnt: false } as Draft<Free>;
    },
    wayChosen(s, { payload }: PayloadAction<{ way: FreeWay; pivotM: number }>) {
      if (s.free === null) return;
      s.way = payload.way;
      s.free = { ...s.free, ...payload, learnt: false };
    },
    movedFreely(
      s,
      { payload }: PayloadAction<{ view: PathPose; pivotM?: number }>,
    ) {
      if (s.free === null || phaseOf(s) !== "view") return;
      s.free = { ...s.free, ...payload } as Draft<Free>;
    },
    wayLearnt(s) {
      if (s.free !== null) s.free.learnt = true;
    },
    /** The metre of the walk nearest to where they move: the stretches round
     *  it are held, and there the walk goes on. */
    strayedTo(s, { payload: atM }: PayloadAction<number>) {
      if (s.free === null || s.pieces === null) return;
      s.atM = nearestPlace(runsOf(s), atM) ?? s.atM;
    },
    /** Back on the walk, at the metre nearest by. */
    wentBack(s) {
      if (s.free === null || phaseOf(s) !== "view") return;
      s.free = null;
      lookLevel(s);
      const here = hereOf(s);
      // Behind the cover until it is there.
      if (here !== undefined && !isLoaded(s, here)) {
        startLeap(s, s.atM, false);
      }
    },
    cardShown(s, { payload: card }: PayloadAction<boolean>) {
      s.card = card && phaseOf(s) === "view" && s.free === null;
      if (s.card) stand(s);
    },
  },
  extraReducers: (builder) => {
    builder.addMatcher(stretchStep, (s, action) => {
      pass(s, action);
      if (splatViewActions.stretchRefused.match(action)) settle(s);
    });
  },
});

/** Along the piece, as far as it can be walked now. Pushed on at its end it
 *  leaps: a walk by itself over every gap, a hand only over a mere jump. */
function stepBy(s: S, metres: number, byItself: boolean): void {
  const { fromM, toM } = reachOf(s);
  const wanted = s.atM + metres;
  s.atM = clamp(wanted, fromM, toM);
  if (s.atM === wanted) {
    s.push = 0;
    return;
  }
  const direction = metres > 0 ? 1 : -1;
  const runs = runsOf(s);
  const run = runs[runAt(runs, s.atM)];
  if (run === undefined) return;
  const pushed = Math.sign(s.push) === -direction ? 0 : s.push;
  const push = pushed + wanted - s.atM;
  const leaps = byItself || Math.abs(push) > PUSH_M;
  const end = direction === 1 ? run.toM : run.fromM;
  if (Math.abs(end - s.atM) > ROUNDED_M) {
    // The next stretch is not loaded. It is waited for only while it is on
    // its way.
    if (isComing(s, direction)) return;
    s.push = push;
    const over = clamp(s.atM + direction * 2 * EDGE_M, run.fromM, run.toM);
    if (leaps) startLeap(s, over, byItself);
    return;
  }
  const next = beyond(s, direction);
  if (next === null) {
    if (byItself) s.walking = false;
    return;
  }
  s.push = push;
  if (byItself || (next.missingM === 0 && leaps)) {
    startLeap(s, next.toM, byItself);
  }
}

export const viewerActions = viewerSlice.actions;
export const viewerReducer = viewerSlice.reducer;
