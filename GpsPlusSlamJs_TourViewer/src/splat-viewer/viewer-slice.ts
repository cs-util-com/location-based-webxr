/**
 * The state of a walk through splats: its stretches, where on the
 * walk the person is, whether they walk by themselves, what leap is under way
 * and where they are once they left the line. The rules live here: nobody stands where
 * nothing was walked or nothing can be shown, and a gap is only ever crossed
 * by a leap. Splats, camera, slider and gestures stay outside.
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

/** A way to move freely: one finger looks and glides, or the place is turned in
 *  the hand. */
export type FreeWay = "glide" | "turn";

/** Somebody has left the walked line. */
export interface Free {
  readonly way: FreeWay;
  /** Where they want to be; the camera eases after it. */
  readonly view: PathPose;
  /** Metres ahead to the point the place is turned round. */
  readonly pivotM: number;
}

export interface ViewerState {
  readonly view: SplatViewState;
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
  /** Something was measured in what is shown without stretches, the splat that
   *  is being made. */
  readonly linesFound: boolean;
  /** The person wants to see no measured lines, in whatever opens next too. */
  readonly linesHidden: boolean;
}

export const initialViewerState = (keep: number): ViewerState => ({
  view: { file: null, stretches: [] },
  stretches: [],
  pieces: null,
  lineDamaged: false,
  trouble: null,
  keep,
  seen: false,
  atM: 0,
  walking: false,
  leap: null,
  free: null,
  linesFound: false,
  linesHidden: false,
});

/** Kept from the end before a stretch that cannot be shown, metres. */
const EDGE_M = 0.2;
/** A shorter piece is skipped when its stretch has a longer one. */
const SHORT_M = 0.5;
/** Nearer than this a place pointed at is walked to, not leapt to. */
const WALKABLE_M = 8;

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

/** Whether the next stretch ahead that is not loaded will be,
 *  while the person stays where they are. One there is no room for comes only
 *  once they are there. */
function isComing(s: ViewerState): boolean {
  const usable = shownStretches(s);
  const here = usable.findIndex((x) => x === hereOf(s));
  const next = usable.slice(here).find((x) => !isLoaded(s, x));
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

/** Where the walk goes on past the end of the piece the person is on; null at
 *  its end. */
function nextPiece(s: ViewerState): number | null {
  const runs = runsOf(s);
  const at = runAt(runs, s.atM);
  return runs[at] === undefined ? null : (runs[at + 1]?.fromM ?? null);
}

/** Whether the person stands where the piece they are on ends. */
const atRunEnd = (s: ViewerState): boolean => {
  const runs = runsOf(s);
  const run = runs[runAt(runs, s.atM)];
  return run !== undefined && s.atM > run.toM - 0.3;
};

/** Whether the walk has no more to show ahead. */
export const isAtEnd = (s: ViewerState): boolean =>
  atRunEnd(s) && nextPiece(s) === null;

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

/** Whether there are measured lines to show or hide. */
export const hasLines = (s: ViewerState): boolean =>
  s.linesFound || shownStretches(s).some((x) => x.measurements !== undefined);

/** The metres the line at the bottom spans. Its slider and what it says go by
 *  this one scale. */
export function scaleOf({ stretches }: ViewerState): {
  readonly fromM: number;
  readonly lengthM: number;
} {
  const fromM = stretches[0]?.fromM ?? 0;
  const toM = Math.max(fromM, ...stretches.map((x) => x.toM));
  return { fromM, lengthM: Math.max(0.1, toM - fromM) };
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
};

/** Nobody walks by themselves any more, nor after the leap under way. */
const stand = (s: S): void => {
  s.walking = false;
  if (s.leap !== null) s.leap.thenWalk = false;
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
  /** Not at the start of the walk but at this metre, and whether the walk goes
   *  on from there by itself. */
  readonly from?: { readonly atM: number; readonly walking: boolean };
}

const viewerSlice = createSlice({
  name: "splatViewer",
  initialState: initialViewerState(1),
  reducers: {
    /** `keep`: the most stretches held at once from now on. */
    opening(s, { payload }: PayloadAction<{ file: string; keep?: number }>) {
      const { view, ...fresh } = initialViewerState(payload.keep ?? s.keep);
      return {
        ...fresh,
        linesHidden: s.linesHidden,
        view: splatViewReducer(
          view,
          splatViewActions.fileOpening({ file: payload.file }),
        ),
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
      const runs = runsOf(s);
      s.atM = nearestPlace(runs, 0) ?? 0;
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
    },
    /** The picture is made anew after it was lost: nothing is loaded. */
    resumed(s) {
      if (s.trouble !== "lost" || s.view.file === null) return;
      const file = s.view.file.id;
      s.trouble = null;
      s.seen = false;
      for (const { number } of s.view.stretches) {
        pass(s, splatViewActions.stretchLetGo({ file, number }));
      }
      for (const stretch of s.view.stretches) {
        if (stretch.status === "loading") stretch.status = "waiting";
      }
    },
    /** Whether the splat that is being made has measured lines. */
    linesFound(s, { payload }: PayloadAction<boolean>) {
      s.linesFound = payload;
    },
    /** The switch that hides the measured lines and shows them again. */
    linesSwitched(s) {
      s.linesHidden = !s.linesHidden;
    },
    /** A frame held the stretch stood in. */
    seen(s) {
      if (s.trouble === null && s.view.file?.status === "open") s.seen = true;
    },

    /** The walk goes on by itself. */
    walkedBy(s, { payload: metres }: PayloadAction<number>) {
      if (canMove(s) && s.walking) stepBy(s, metres);
    },
    /** A walk without gliding: the next view, `metres` on. */
    steppedOn(s, { payload: metres }: PayloadAction<number>) {
      if (!canMove(s) || !s.walking) return;
      const { toM } = reachOf(s);
      if (s.atM < toM - 0.05) {
        startLeap(s, Math.min(toM, s.atM + metres), true);
      } else stepBy(s, metres);
    },
    /** The one button, which plays and stops the walk: from the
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
      } else if (canMove(s)) s.walking = true;
    },
    /** The slider: to any place of the walk, also one that is
     *  not loaded, and from off the walk. To a far one it leaps. */
    slidTo(s, { payload: atM }: PayloadAction<number>) {
      if (s.pieces === null || s.trouble !== null) return;
      const toM = nearestPlace(runsOf(s), atM);
      if (toM === null) return;
      s.walking = false;
      s.free = null;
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
    /** The cover is closed: the person is there. */
    leapCovered(s) {
      if (s.leap === null || s.leap.there) return;
      s.atM = s.leap.toM;
      s.leap.there = true;
    },
    /** The picture of the new place is there: the cover opens. */
    leapEnded(s) {
      if (s.leap?.there !== true) return;
      s.walking = s.leap.thenWalk;
      s.leap = null;
    },

    /** Off the walk, from the view there is. */
    freed(s, { payload }: PayloadAction<{ view: PathPose; pivotM: number }>) {
      if (!canMove(s)) return;
      s.walking = false;
      s.free = { ...payload, way: "glide" } as Draft<Free>;
    },
    wayChosen(s, { payload }: PayloadAction<{ way: FreeWay; pivotM: number }>) {
      if (s.free === null) return;
      s.free = { ...s.free, ...payload };
    },
    movedFreely(
      s,
      { payload }: PayloadAction<{ view: PathPose; pivotM?: number }>,
    ) {
      if (s.free === null || phaseOf(s) !== "view") return;
      s.free = { ...s.free, ...payload } as Draft<Free>;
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
      const here = hereOf(s);
      // Behind the cover until it is there.
      if (here !== undefined && !isLoaded(s, here)) {
        startLeap(s, s.atM, false);
      }
    },
  },
  extraReducers: (builder) => {
    builder.addMatcher(stretchStep, (s, action) => {
      pass(s, action);
      if (splatViewActions.stretchRefused.match(action)) settle(s);
    });
  },
});

/** Ahead along the piece, as far as it can be walked now. At its end the walk
 *  leaps over the gap. */
function stepBy(s: S, metres: number): void {
  const { toM } = reachOf(s);
  const wanted = s.atM + metres;
  s.atM = Math.min(wanted, toM);
  if (s.atM === wanted) return;
  const runs = runsOf(s);
  const run = runs[runAt(runs, s.atM)];
  if (run === undefined) return;
  if (run.toM - s.atM > ROUNDED_M) {
    // The next stretch is not loaded. It is waited for only while it is on
    // its way.
    if (!isComing(s)) startLeap(s, Math.min(s.atM + 2 * EDGE_M, run.toM), true);
    return;
  }
  const next = nextPiece(s);
  if (next === null) s.walking = false;
  else startLeap(s, next, true);
}

export const viewerActions = viewerSlice.actions;
export const viewerReducer = viewerSlice.reducer;
