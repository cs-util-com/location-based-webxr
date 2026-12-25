/**
 * An opened walk in motion: it runs the frames, moves the camera after the
 * store, walks by itself, plays leaps behind the cover, fades the stretches
 * into each other and keeps the needed ones loaded. It draws only while
 * something moves.
 *
 * @see viewer-show.ts.md
 */

import type {
  SplatPackageRead,
  StretchSplat,
} from "../splat-view/read-splat-package.js";
import type { SplatBounds } from "../splat-view/splat-bounds.js";
import {
  type Eased,
  eased,
  isThere,
  outsideView,
  walkView,
  wantedOf,
} from "./camera-ease.js";
import type { Shown } from "./free-hands.js";
import { easedView, mixed, type Place, placeOf } from "./free-move.js";
import { opacityAt } from "./near-stretches.js";
import {
  followWalk,
  LOAD_LIMIT_MS,
  type StretchLoaderDeps,
} from "./stretch-loader.js";
import type { Hands } from "./viewer-hands.js";
import type { Hud } from "./viewer-hud.js";
import type { ViewerLog } from "./viewer-log.js";
import {
  hereOf,
  lookAt,
  viewerActions as A,
  type ViewerState,
} from "./viewer-slice.js";
import type { GroundLine, StageColours, ViewerStage } from "./viewer-stage.js";
import type { Look } from "./viewer-words.js";
import {
  nearestMetre,
  paceAt,
  type PathPose,
  poseAt,
  type WalkPath,
} from "./walk-path.js";

type Opened = Extract<SplatPackageRead, { kind: "read" }>;

export interface ShowDeps {
  readonly store: StretchLoaderDeps["store"] & {
    dispatch(action: ReturnType<(typeof A)[keyof typeof A]>): unknown;
  };
  readonly file: string;
  readonly readStretch: Opened["readStretch"];
  /** The camera's way; null when the file has none to walk on. */
  readonly path: WalkPath | null;
  readonly makeStage: (hooks: {
    readonly onChange: () => void;
    readonly onLost: () => void;
  }) => ViewerStage;
  readonly colours: () => {
    readonly stage: StageColours;
    readonly looks: Readonly<Record<Look, string>>;
  };
  readonly hands: Pick<Hands, "tick" | "busy" | "dragged">;
  readonly hud: Pick<Hud, "render" | "place" | "cover" | "edges">;
  readonly log: Pick<ViewerLog, "stretch" | "frame">;
  /** Reduced motion. */
  readonly calm: () => boolean;
  readonly touch: boolean;
  readonly win: Pick<
    Window,
    "requestAnimationFrame" | "cancelAnimationFrame" | "document"
  >;
}

export interface Show {
  readonly stage: ViewerStage;
  /** What is in the picture; null before the first one. */
  shown(): Shown | null;
  /** Something changed that a frame should show. */
  wake(): void;
  /** The tab was hidden or is seen again: the time up to the next frame is
   *  no time somebody waited. */
  pause(): void;
  /** The window or its colours changed. */
  repaint(): void;
  dispose(): void;
}

/** Nothing moved for this long: the button and the words come back. */
const QUIET_MS = 700;
/** The cover closes or opens in this time, seconds. */
const COVER_S = 0.19;
const COVER_CALM_S = 0.1;
/** Reduced motion: the walk shows a new view every few metres instead. */
const CALM_STEP_M = 2.5;
const CALM_STEP_S = 2.2;
/** m/s every second: how a walk by itself gets going. */
const GET_GOING = 0.6;
/** Per second: how fast the way back to the walk goes, and how fast the other
 *  stretches come into view off the walk. */
const HOME_RATE = 4;
/** Seconds a way to move is used until its hint goes. */
const LEARNT_S = 6;
/** Points of the walk the view from above looks at, at most. */
const ABOVE_POINTS = 200;

/** Throws where the stage cannot be made. */
export function startShow(deps: ShowDeps): Show {
  const { store, hands, hud, log } = deps;
  const dispatch: ShowDeps["store"]["dispatch"] = (action: never) =>
    store.dispatch(action);
  const state = (): ViewerState => store.getState();
  /** The way as long as the store walks it: once every stretch it passes is
   *  refused, what is left is looked at from outside. */
  const pathNow = (): WalkPath | null =>
    state().pieces === null ? null : deps.path;
  let disposed = false;
  let asked: number | null = null;
  let lastAt: number | null = null;
  let lastMoved = -Infinity;
  let camera: Eased = wantedOf(state());
  let covered = 1;
  let soft = 0;
  let speed = 0;
  let stood = 0;
  let settledFrames = 0;
  /** Seen time since the stretch stood in is loaded but not drawn, ms. */
  let unseenMs = 0;
  let top: PathPose | null = null;
  const boxes = new Map<number, SplatBounds>();
  const solids = new Map<number, StretchSplat["solid"]>();
  let drawn: PathPose | null = null;
  /** Off the walk, or on the way back to it: the view there and how much of
   *  it is left, 1 to 0. */
  let loose: { readonly view: PathPose; readonly left: number } | null = null;
  /** How far all held stretches are in view, not only the one stood in. */
  let roamed = 0;
  let strayed: PathPose | null = null;
  let used = { way: "", s: 0 };
  let place: { readonly held: string; readonly is: Place | null } = {
    held: "",
    is: null,
  };

  function wake(): void {
    // The only place that asks for a frame. The splat renderer calls it from
    // inside one, and a second request each time would double them.
    if (disposed || asked !== null) return;
    asked = deps.win.requestAnimationFrame(frame);
  }

  const stage = deps.makeStage({
    onChange: wake,
    onLost: () => dispatch(A.stopped({ file: deps.file, kind: "lost" })),
  });
  const { layer } = stage;

  /* ----- what is drawn beside the splats ----- */

  const points = deps.path?.pieces.flatMap((p) => p.points) ?? [];
  const few = points
    .filter((_, i) => i % Math.ceil(points.length / ABOVE_POINTS) === 0)
    .map((p) => p.position);

  function groundLines(): GroundLine[] {
    const path = pathNow();
    if (path === null) return [];
    const { looks } = deps.colours();
    const s = state();
    return s.stretches.flatMap((stretch) => {
      const look = lookAt(s, stretch);
      return path.pieces.map((piece) => ({
        points: piece.points
          .filter((p) => p.atM >= stretch.fromM && p.atM <= stretch.toM)
          .map((p) => p.position),
        colour: looks[look],
        dashed: look === "missing" || look === "refused",
      }));
    });
  }

  let painted = "";
  function repaint(): void {
    stage.resize();
    stage.paint(groundLines(), deps.colours().stage);
    top = null;
    wake();
  }
  /** The ground line shows which stretches there are. */
  const paintNews = (): void => {
    const s = state();
    const now = s.stretches.map((x) => lookAt(s, x)).join();
    if (now === painted) return;
    painted = now;
    repaint();
  };

  /* ----- one frame ----- */

  function walkOn(dt: number): void {
    const s = state();
    const path = pathNow();
    if (!s.walking || path === null) {
      speed = 0;
      stood = 0;
      return;
    }
    if (deps.calm()) {
      stood += dt;
      if (stood < CALM_STEP_S || covered > 0) return;
      stood = 0;
      dispatch(A.steppedOn(CALM_STEP_M));
      return;
    }
    if (covered > 0.5) return;
    speed = Math.min(paceAt(path, s.atM), speed + dt * GET_GOING);
    dispatch(A.walkedBy(speed * dt));
  }

  /** Closes the cover for a leap, and opens it when the picture is there.
   *  Behind it the camera does not glide. */
  function moveCover(dt: number): void {
    const s = state();
    const closing = !s.seen || s.leap !== null;
    const step = dt / (deps.calm() ? COVER_CALM_S : COVER_S);
    covered = Math.min(1, Math.max(0, covered + (closing ? step : -step)));
    if (covered < 1) return;
    if (s.leap?.there === false) {
      dispatch(A.leapCovered());
      settledFrames = 0;
      unseenMs = 0;
    }
    // Behind the cover the person can be put elsewhere again, where the
    // stretch they were to stand in is refused.
    camera = wantedOf(state());
    if (s.free === null) {
      loose = null;
      roamed = 0;
    }
  }

  /** Off the walk the view goes after the hands; back on it, what is left of
   *  the view there fades out. Says whether anything moved. */
  function roam(dt: number): boolean {
    const s = state();
    const { free } = s;
    if (free === null && loose === null && roamed === 0) return false;
    const calm = deps.calm();
    const share = calm ? 1 : 1 - Math.exp(-dt * HOME_RATE);
    const goal = Number(free !== null);
    const before = { loose, roamed };
    roamed += (goal - roamed) * share;
    if (Math.abs(goal - roamed) < 0.002) roamed = goal;
    if (free === null) {
      const left = (loose?.left ?? 0) * (1 - share);
      loose = loose === null || left < 0.002 ? null : { ...loose, left };
      return true;
    }
    camera = wantedOf(s);
    const from = loose?.view ?? drawn ?? free.view;
    const view = calm ? free.view : easedView(from, free.view, dt);
    if (loose?.view !== view || loose.left !== 1) loose = { view, left: 1 };
    const path = pathNow();
    // Only after a step: an action wakes the next frame.
    if (path !== null && strayed !== free.view) {
      strayed = free.view;
      dispatch(A.strayedTo(nearestMetre(path, strayed.position, s.atM)));
    }
    const moves = loose !== before.loose || roamed !== before.roamed;
    if (used.way !== free.way) used = { way: free.way, s: 0 };
    if (!free.learnt && (moves || hands.busy())) {
      used.s += dt;
      if (used.s > LEARNT_S) {
        used.s = 0;
        dispatch(A.wayLearnt());
      }
    }
    return moves;
  }

  function fade(): void {
    const s = state();
    const here = hereOf(s);
    const path = pathNow();
    for (const { number } of layer.stats().stretches) {
      const stretch = s.stretches.find((x) => x.number === number);
      if (stretch === undefined) continue;
      const seen =
        path === null
          ? Math.max(Number(stretch === here), roamed)
          : opacityAt(stretch, camera.atM, Math.max(camera.lift, roamed));
      layer.setOpacity(number, seen);
    }
  }

  /** The view the walk gives, or a stretch from outside. */
  function boundView(path: WalkPath | null): PathPose | null {
    if (path !== null) {
      const above = (): PathPose => (top ??= stage.above(few));
      return walkView(path, camera, above);
    }
    const here = hereOf(state());
    const box = here === undefined ? undefined : boxes.get(here.number);
    return box === undefined
      ? null
      : outsideView(box, camera, stage.narrowFov());
  }

  function draw(): void {
    const path = pathNow();
    const bound = boundView(path);
    const view =
      loose === null || bound === null || loose.left === 1
        ? (loose?.view ?? bound)
        : mixed(bound, loose.view, loose.left);
    if (view === null) return;
    drawn = view;
    stage.draw(
      view,
      camera.lift,
      path === null ? [0, 0, 0] : poseAt(path, camera.atM).position,
    );
  }

  /** The splats held now, to move among. */
  function placeNow(): Place | null {
    const { stretches } = layer.stats();
    const held = stretches.map((x) => x.number).join();
    if (held !== place.held && held !== "") {
      place = {
        held,
        is: placeOf(
          stretches.flatMap((x) => solids.get(x.number) ?? []),
          stretches.map((x) => x.bounds),
        ),
      };
    }
    return place.is;
  }

  /** The first frames after a stretch was loaded, or after a leap, are empty
   *  or sorted for the old place. Only when two in a row were whole is it
   *  there. */
  function lookWhetherThere(ms: number): void {
    const s = state();
    if (s.seen && s.leap?.there !== true) return;
    const here = hereOf(s);
    const loaded = layer
      .stats()
      .stretches.some((x) => x.number === here?.number);
    if (here === undefined || !loaded) return;
    settledFrames = layer.settled(here.number) ? settledFrames + 1 : 0;
    if (!deps.win.document.hidden) unseenMs += ms;
    if (settledFrames >= 2) {
      unseenMs = 0;
      dispatch(s.leap === null ? A.seen() : A.leapEnded());
    } else if (unseenMs > LOAD_LIMIT_MS) {
      log.stretch({ kind: "late", number: here.number });
      dispatch(A.stopped({ file: deps.file, kind: "stuck" }));
    }
  }

  function frame(now: number): void {
    asked = null;
    if (disposed) return;
    const ms = lastAt === null ? 16 : now - lastAt;
    // A slow frame moves as far as a quarter of a second, never a leap.
    const dt = Math.min(0.25, Math.max(0.001, ms / 1000));
    lastAt = now;
    hands.tick(dt);
    walkOn(dt);
    moveCover(dt);
    const wanted = wantedOf(state());
    const before = camera;
    camera = eased(camera, wanted, dt, {
      calm: deps.calm(),
      dragged: hands.dragged(),
    });
    const roams = roam(dt);
    const fast = loose === null ? Math.abs(camera.atM - before.atM) / dt : 0;
    if (roams || !isThere(before, camera)) lastMoved = now;
    const quiet = now - lastMoved > QUIET_MS;
    fade();
    draw();
    lookWhetherThere(Math.min(1000, ms));

    const s = state();
    if (disposed || s.trouble !== null) return;
    const rush = hands.dragged()
      ? Math.min(0.6, Math.max(0, (fast - 6) / 20))
      : 0;
    hud.cover(Math.max(covered, rush));
    const edge = camera.lift > 0.3 ? 0 : Math.min(1, fast / 3) * 0.75;
    soft += (edge - soft) * (1 - Math.exp(-dt * 6));
    if (soft < 0.002) soft = 0;
    hud.edges(soft);
    hud.place(s, camera.atM);
    const busy = hands.busy();
    hud.render(s, {
      touch: deps.touch,
      quiet,
      busy,
      dragged: hands.dragged(),
      atM: camera.atM,
    });

    const here = hereOf(s);
    const settled = here === undefined || layer.settled(here.number);
    const goesOn = [
      ...[!isThere(camera, wantedOf(s)), !quiet, !settled, covered > 0],
      ...[s.walking, s.leap !== null, !s.seen, busy, soft > 0],
    ].some(Boolean);
    log.frame(now, goesOn);
    if (goesOn) wake();
    else lastAt = null;
  }

  /* ----- following ----- */

  const stopLoading = followWalk({
    store,
    file: deps.file,
    layer,
    readStretch: async (number) => {
      const read = await deps.readStretch(number);
      if (read.kind === "read") {
        boxes.set(number, read.bounds);
        solids.set(number, read.solid);
      }
      return read;
    },
    onNote: (note) => {
      if (note.kind === "let-go") solids.delete(note.number);
      log.stretch(note);
    },
    now: () => performance.now(),
  });
  const unsubscribe = store.subscribe(() => {
    if (disposed) return;
    paintNews();
    wake();
  });
  paintNews();
  wake();

  return {
    stage,
    shown: () => {
      const is = placeNow();
      return drawn === null || is === null
        ? null
        : { view: drawn, half: stage.halfView(), place: is };
    },
    wake,
    pause: () => {
      lastAt = null;
    },
    repaint,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      if (asked !== null) deps.win.cancelAnimationFrame(asked);
      unsubscribe();
      stopLoading();
      stage.dispose();
    },
  };
}
