/**
 * One world from the street to the whole Earth, a trial behind `?world`:
 * when the globe (`world-globe.ts`) is loaded, drawn and put to rest, how far
 * the controls reach meanwhile, and the hands-off run out and back
 * (`zoomrun=<seconds>`). The globe's programs are compiled ahead while the
 * city still shows, and the switch either way cross-fades the old view's
 * last picture. Light: it imports no globe code; the page itself imports
 * it only with the switch.
 *
 * @see world-trial.ts.md
 */
import { MOUSE, TOUCH } from "three";
import type { PerfSection } from "gps-plus-slam-app-framework/utils/perf-recorder";

import type {
  WorldCredit,
  WorldGlobe,
  WorldGlobeOptions,
  WorldParts,
} from "./world-globe.js";
import { arrivesWithin } from "./arrives-within.js";
import { createGroundBase } from "./ground-base.js";
import {
  createCompileAhead,
  type CompileAhead,
} from "./world-compile-ahead.js";
import { createWorldFade } from "./world-fade.js";
import {
  wantsGlobe,
  zoomRunDistanceM,
  zoomRunReachesAtS,
  WORLD_HAND_OVER,
  type WorldMode,
  type ZoomRun,
} from "./world-hand-over.js";

export const WORLD_TRIAL = Object.freeze({
  /** The city alone has nothing to show farther out than this. */
  waitAtM: 6000,
  /** The globe's code has failed when it is not there after this long. */
  maxFetchMs: 30_000,
  /** The globe is drawn under the city for this long at least. */
  minLoadMs: 500,
  /** And shown after this long, complete or not. */
  maxLoadMs: 20_000,
  /** Beside the first load the globe draws a frame each so many ms. */
  besideLoadFrameMs: 200,
  /** The hands-off run turns back at this distance: the whole Earth. */
  runToM: 25_000_000,
  /** The run holds here until the globe draws. */
  runHoldM: 2500,
  /** Beyond it a drag turns the view, as the place is a dot. */
  turnFromM: WORLD_HAND_OVER.blendToM,
});

/** Distances whose crossings the perf log dates. */
const MARKS_M = [2e3, 4e3, 1e4, 1e5, 1e6, 1e7] as const;

type Stage = "city" | "loading" | "globe" | "failed";

/** How `BuildingView` drives the world around its scene. */
export interface WorldDrawer {
  /** Before the controls' update: moves the camera during a run. */
  driveCamera(atMs: number): void;
  /** Draws the frame; false: the city's own frame is still to be drawn. */
  draw(atMs: number): boolean;
  /** After the whole frame (the city's too): the switch's cross-fade. */
  afterFrame(atMs: number): void;
  /** Whether the next frame follows without anybody asking. */
  wantsFrame(): boolean;
  /** The user's gesture ends the run. */
  tookCamera(): void;
  perfSection(): PerfSection;
  /** Frees the globe (AR needs the memory). */
  release(): void;
}

export interface WorldTrial extends WorldDrawer {
  /** The first load is done: `on` may start, and the run. */
  start(): void;
  /**
   * The page's first refresh has ended, with a city or without one. Without
   * one no `start()` follows, so the globe stops waiting for it.
   */
  bootEnded(): void;
  /** Runs `run` once the globe is drawn, or has failed. */
  whenDrawn(run: () => void): void;
  /** The link's distance while the camera is still to go there. */
  linkDistanceM(): number | undefined;
}

export interface WorldTrialOptions {
  readonly mode: WorldMode;
  readonly runSeconds: number | undefined;
  /**
   * The link's camera distance. The controls hold the camera near the city
   * until the globe stands; after its first frame the camera goes there,
   * unless the user moved it or a run drives it.
   */
  readonly standAtM: number | undefined;
  readonly parts: WorldParts;
  readonly loadGlobe: () => Promise<(o: WorldGlobeOptions) => WorldGlobe>;
  readonly globe: Omit<WorldGlobeOptions, "parts" | "groundBase">;
  readonly requestFrame: () => void;
}

interface RunState extends ZoomRun {
  atS: number;
  lastMs: number | undefined;
}

/** Inline: the page's own style sheet stays as it is without the switch. */
const BOX_STYLE =
  "position:absolute;left:8px;bottom:8px;z-index:5;max-width:min(30rem,70%);" +
  "max-height:50%;overflow:auto;padding:4px 8px;border-radius:4px;" +
  "font:12px/1.4 system-ui,sans-serif;color:#fff;background:#10141cb3;";

function creditsElement(
  credits: readonly WorldCredit[],
  note: string,
): HTMLElement {
  const box = document.createElement("details");
  box.className = "world-credits";
  box.style.cssText = BOX_STYLE;
  const head = document.createElement("summary");
  head.textContent = "Globe credits";
  const list = document.createElement("ul");
  for (const { full, href } of credits) {
    const item = document.createElement("li");
    const link = document.createElement("a");
    link.href = href;
    link.target = "_blank";
    link.rel = "noopener";
    link.style.color = "inherit";
    link.textContent = full;
    item.append(link);
    list.append(item);
  }
  const text = document.createElement("p");
  text.textContent = note;
  box.append(head, list, text);
  return box;
}

function labelElement(text: string): HTMLElement {
  const label = document.createElement("div");
  label.className = "world-label";
  label.style.cssText = BOX_STYLE;
  label.setAttribute("role", "status");
  label.textContent = text;
  return label;
}

const LABELS: Partial<Record<Stage, string>> = {
  loading: "Loading the globe",
  failed: "The globe did not load",
};

export function createWorldTrial(options: WorldTrialOptions): WorldTrial {
  const { mode, parts, requestFrame, runSeconds } = options;
  const { camera, controls, container, renderer } = parts;
  const own = {
    maxDistance: controls.maxDistance,
    maxPolarAngle: controls.maxPolarAngle,
    zoomSpeed: controls.zoomSpeed,
    left: controls.mouseButtons.LEFT,
    one: controls.touches.ONE,
  };
  let stage: Stage = "city";
  let started = false;
  /** The first load needs the line no more: it is done, or brought nothing. */
  let loadOver = false;
  let globe: WorldGlobe | undefined;
  let fetching = false;
  /** Counts releases, so a load that one overtook is dropped. */
  let generation = 0;
  let loadingSince: number | undefined;
  /** From here its longest wait counts. */
  let lateFrom: number | undefined;
  /** The frame after the globe was made: its making filled that frame. */
  let fresh = false;
  /** Until its programs are ready, the globe's frames only compile. */
  let compiling: CompileAhead | undefined;
  /** The first frame that shows a globe counts the programs it adds. */
  let firstShown = false;
  const fade = createWorldFade(renderer);
  let overlay: HTMLElement | undefined;
  const waiting: (() => void)[] = [];
  const events: { atMs: number; what: string }[] = [];
  let lastM: number | undefined;
  let run: RunState | undefined;
  let runQueued = runSeconds !== undefined;
  let linkM = runQueued ? undefined : options.standAtM;
  /**
   * The link will show the globe for certain: it loads beside the first
   * load, not after it. Not with the browser's data saver on.
   */
  const early =
    (runQueued || mode === "on") && options.globe.savesData !== true;
  /** The first load goes first: the globe takes little until it is over. */
  const besideLoad = () => early && !loadOver;
  let paceTimer: ReturnType<typeof setTimeout> | undefined;
  /** The early load is still to be finished. */
  let ahead = early;
  /** Loaded early and not shown yet: nobody zoomed out for it. */
  let unseen = early;

  const note = (atMs: number, what: string) => {
    events.push({ atMs: Math.round(atMs * 10) / 10, what });
  };
  const distanceM = () => camera.position.distanceTo(controls.target);

  const show = (next: Stage, atMs: number) => {
    if (stage === next) return;
    stage = next;
    note(atMs, next);
    container.dataset["world"] = next;
    if (next === "globe") {
      unseen = false;
      refineWhenShown();
    }
    overlay?.remove();
    const label = LABELS[next];
    if (next === "globe" && globe !== undefined) {
      overlay = creditsElement(globe.credits, globe.note);
    } else {
      overlay = label === undefined ? undefined : labelElement(label);
      renderer.info.autoReset = true;
    }
    if (overlay !== undefined) container.append(overlay);
  };

  /**
   * An early globe asks for coarse land until the first load is over and it
   * is shown: before, the coarse land would wait for the fine one.
   */
  const refineWhenShown = () => {
    if (early && loadOver && stage === "globe") globe?.setCoarse(false);
  };

  /** Calls those that waited for the globe or its failure. */
  const tellWaiting = () => {
    for (const after of waiting.splice(0)) after();
  };

  const steer = () => {
    const far = stage === "globe" && distanceM() > WORLD_TRIAL.turnFromM;
    controls.maxDistance =
      stage === "globe" && globe !== undefined
        ? globe.farthestM()
        : stage === "failed"
          ? own.maxDistance
          : Math.min(own.maxDistance, WORLD_TRIAL.waitAtM);
    controls.zoomSpeed = far ? 2 * own.zoomSpeed : own.zoomSpeed;
    controls.maxPolarAngle = far ? 0.48 * Math.PI : own.maxPolarAngle;
    controls.mouseButtons.LEFT = far ? MOUSE.ROTATE : own.left;
    controls.touches.ONE = far ? TOUCH.ROTATE : own.one;
  };

  const groundBase = createGroundBase({
    ...parts.groundMaterials,
    ground: parts.ground,
    scene: parts.scene,
    neutral: parts.groundNeutral,
  });

  const away = camera.position.clone();
  const standAt = (m: number) => {
    away.copy(camera.position).sub(controls.target).setLength(m);
    camera.position.copy(controls.target).add(away);
  };

  const standWhereTheLinkSays = (drawn: WorldGlobe) => {
    if (linkM === undefined) return;
    const m = Math.min(linkM, drawn.farthestM());
    linkM = undefined;
    if (m > distanceM()) standAt(m);
  };

  const fail = (error: unknown) => {
    console.warn("The globe failed, the city stays:", error);
    const broken = globe;
    globe = undefined;
    compiling?.dispose();
    compiling = undefined;
    fade.dispose();
    linkM = undefined;
    groundBase.follow(undefined);
    try {
      broken?.dispose();
    } catch {
      // What is left of it must not take the city's frames down.
    }
    // A throw between two passes leaves the globe's own texture as target.
    renderer.setRenderTarget(null);
    // Without the globe there is nothing to see from farther out, and the
    // controls' own limit may be none.
    if (distanceM() > WORLD_TRIAL.waitAtM) standAt(WORLD_TRIAL.waitAtM);
    show("failed", performance.now());
    tellWaiting();
    requestFrame();
  };

  const cityIsEmpty = () => parts.city.children.length === 0;

  let endFirstLoad = () => {};
  const firstLoad = new Promise<void>((resolve) => {
    endFirstLoad = resolve;
  });
  const loadIsOver = () => {
    loadOver = true;
    endFirstLoad();
    refineWhenShown();
    requestFrame();
  };
  /** The globe's code; its time limit starts when the first load is over. */
  const globeCode = async () => {
    const code = options.loadGlobe();
    if (besideLoad()) await Promise.race([code, firstLoad]);
    return arrivesWithin(code, WORLD_TRIAL.maxFetchMs);
  };

  const fetchGlobe = () => {
    if (fetching) return;
    fetching = true;
    const mine = generation;
    globeCode()
      .then((create) => {
        if (mine !== generation) return;
        globe = create({ ...options.globe, parts, groundBase });
        if (unseen || besideLoad()) globe.setCoarse(true);
        fresh = true;
        firstShown = true;
        compiling = createCompileAhead(renderer);
        fetching = false;
        requestFrame();
      })
      .catch((error: unknown) => {
        if (mine === generation) fail(error);
      });
  };

  const endRun = (atMs: number, how: "done" | "stopped") => {
    if (run === undefined) return;
    run = undefined;
    note(atMs, `run ${how}`);
    container.dataset["zoomrun"] = how;
  };

  /** Ends the run, also one still waiting for its start. */
  const stopRun = () => {
    if (runQueued) {
      runQueued = false;
      container.dataset["zoomrun"] = "stopped";
    }
    endRun(performance.now(), "stopped");
  };

  const beginRun = (atMs: number) => {
    if (!runQueued || !started || runSeconds === undefined) return;
    runQueued = false;
    run = {
      seconds: runSeconds,
      fromM: distanceM(),
      toM: WORLD_TRIAL.runToM,
      atS: 0,
      lastMs: undefined,
    };
    note(atMs, "run started");
    container.dataset["zoomrun"] = "running";
  };

  const advanceRun = (atMs: number) => {
    beginRun(atMs);
    if (run === undefined) return;
    const passedS = run.lastMs === undefined ? 0 : (atMs - run.lastMs) / 1000;
    run.lastMs = atMs;
    const nextM = zoomRunDistanceM(run, run.atS + passedS);
    // The way out waits for the globe: there is nothing to see without it.
    const onWayOut = run.atS < run.seconds / 2;
    if (stage === "failed") {
      endRun(atMs, "stopped");
      return;
    }
    if (stage !== "globe" && onWayOut && nextM > WORLD_TRIAL.runHoldM) {
      // Slow frames step far: it must reach the hold, where the globe loads.
      run.atS = zoomRunReachesAtS(run, WORLD_TRIAL.runHoldM);
      standAt(Math.max(run.fromM, WORLD_TRIAL.runHoldM));
      return;
    }
    run.atS += passedS;
    if (stage === "globe" && globe !== undefined) {
      standAt(Math.min(nextM, globe.farthestM()));
    } else {
      standAt(nextM);
    }
    if (run.atS >= run.seconds) endRun(atMs, "done");
  };

  const markCrossings = (m: number, atMs: number) => {
    for (const mark of MARKS_M) {
      if (lastM === undefined || lastM > mark === m > mark) continue;
      note(
        atMs,
        `${m > mark ? "out over" : "back under"} ${String(mark / 1000)} km`,
      );
    }
    lastM = m;
  };

  /**
   * The globe's programs: its frames compile, not draw, until the land has
   * come and all are ready; a program that did not link fails the globe. Then the tables
   * those frames left empty are drawn again. True once done.
   */
  const compileUnder = (
    ready: WorldGlobe,
    m: number,
    atMs: number,
    late: boolean,
  ): boolean => {
    if (compiling === undefined) return true;
    compiling.frame(() => {
      ready.frame(m, false);
      fade.prepare();
    });
    // The land's tiles bring materials of their own, seconds after the
    // globe's sky and clouds.
    const linked = compiling.done();
    if (!(linked && ready.landIn()) && !late) return false;
    const failure = linked ? compiling.failure() : null;
    note(atMs, `${String(compiling.seen())} programs compiled ahead`);
    compiling.dispose();
    compiling = undefined;
    if (failure !== null) throw new Error(failure);
    ready.redrawTables();
    return false;
  };

  /** Near the ground nobody waits for the globe: it loads in silence. */
  const showLoading = (wanted: boolean, atMs: number) => {
    show(wanted ? "loading" : "city", atMs);
  };

  /** True once the globe may be shown; until then it draws unseen. */
  const loadUnder = (ready: WorldGlobe, m: number, atMs: number): boolean => {
    loadingSince ??= atMs;
    const passedMs = atMs - loadingSince;
    // Beside the first load it has no longest wait: the line is shared.
    if (!besideLoad()) lateFrom ??= atMs;
    const late =
      lateFrom !== undefined && atMs - lateFrom >= WORLD_TRIAL.maxLoadMs;
    if (fresh) {
      fresh = false;
      return false;
    }
    if (!compileUnder(ready, m, atMs, late)) return false;
    ready.frame(m, false);
    const settled = passedMs >= WORLD_TRIAL.minLoadMs && ready.ready();
    if (!settled && !late) return false;
    loadingSince = lateFrom = undefined;
    ahead = false;
    return true;
  };

  /** Drawn under the city, in silence too. */
  const drawsUnder = () => globe !== undefined && loadingSince !== undefined;
  const drawsGlobe = () => stage === "globe" || drawsUnder();

  container.dataset["world"] = stage;
  if (runQueued) container.dataset["zoomrun"] = "waiting";
  steer();
  if (early) fetchGlobe();

  return {
    driveCamera(atMs) {
      steer();
      advanceRun(atMs);
    },
    draw(atMs) {
      const m = distanceM();
      markCrossings(m, atMs);
      // A globe that draws this frame shares the shadows out itself.
      parts.atmosphere.setCloudShadowShare(1);
      if (stage === "failed") return false;
      // Also while the city draws alone: at the switch nothing may jump.
      groundBase.follow(m);
      const allowed = mode === "zoom" || loadOver || early;
      // An early load has no way out to wait for: the nearer distance counts.
      const wanted =
        allowed && wantsGlobe(mode, m, stage === "globe" || unseen);
      if (!wanted && !ahead) {
        if (stage === "globe" && !fade.fading()) fade.start(atMs);
        show("city", atMs);
        loadingSince = lateFrom = undefined;
        return false;
      }
      // The city comes first; its first houses ask for a frame.
      if (besideLoad() && stage !== "globe" && cityIsEmpty()) return false;
      if (globe === undefined) {
        showLoading(wanted, atMs);
        fetchGlobe();
        return false;
      }
      try {
        if (stage !== "globe") {
          showLoading(wanted, atMs);
          if (!loadUnder(globe, m, atMs)) return false;
          show(wanted ? "globe" : "city", atMs);
          if (!wanted) return false;
          if (!fade.fading()) fade.start(atMs);
        }
        // One frame's passes are counted together.
        renderer.info.autoReset = false;
        renderer.info.reset();
        const programs = renderer.info.programs?.length ?? 0;
        globe.frame(m, true);
        if (firstShown) {
          firstShown = false;
          const added = (renderer.info.programs?.length ?? 0) - programs;
          note(atMs, `first globe frame added ${String(added)} programs`);
        }
        // First the distance: an orbit that waited starts from it.
        standWhereTheLinkSays(globe);
        tellWaiting();
        return true;
      } catch (error) {
        // The globe may have shared the shadows out before it threw; the
        // city draws this very frame.
        parts.atmosphere.setCloudShadowShare(1);
        fail(error);
        return false;
      }
    },
    afterFrame(atMs) {
      clearTimeout(paceTimer);
      if (besideLoad() && drawsGlobe()) {
        paceTimer = setTimeout(requestFrame, WORLD_TRIAL.besideLoadFrameMs);
      }
      if (fade.fading()) {
        fade.draw(atMs);
        return;
      }
      // The picture a switch fades out: the city's while the globe gets
      // ready, the globe's while the camera is low enough to go back.
      const keeping =
        drawsUnder() ||
        (stage === "globe" && distanceM() < WORLD_HAND_OVER.blendToM);
      if (keeping) fade.keep();
    },
    wantsFrame: () =>
      (drawsGlobe() && !besideLoad()) ||
      fade.fading() ||
      run !== undefined ||
      (runQueued && started),
    tookCamera() {
      linkM = undefined;
      stopRun();
    },
    perfSection: () => ({
      lines: [
        `world ${mode} · ${stage}`,
        ...events.map(({ atMs, what }) => `${what} at ${String(atMs)} ms`),
      ],
      json: {
        mode,
        stage,
        ...(runSeconds === undefined ? {} : { runSeconds }),
        events: [...events],
      },
    }),
    release() {
      stopRun();
      clearTimeout(paceTimer);
      linkM = undefined;
      generation += 1;
      fetching = false;
      loadingSince = lateFrom = undefined;
      ahead = unseen = false;
      fresh = false;
      compiling?.dispose();
      compiling = undefined;
      fade.dispose();
      const held = globe;
      globe = undefined;
      held?.dispose();
      groundBase.follow(undefined);
      parts.atmosphere.setCloudShadowShare(1);
      if (stage !== "failed") show("city", performance.now());
      steer();
    },
    start() {
      started = true;
      loadIsOver();
    },
    bootEnded() {
      // With houses the load goes on: the cells around them, the forests.
      if (!loadOver && cityIsEmpty()) loadIsOver();
    },
    linkDistanceM: () => linkM,
    whenDrawn(after) {
      if (stage === "globe" || stage === "failed") after();
      else waiting.push(after);
    },
  };
}
