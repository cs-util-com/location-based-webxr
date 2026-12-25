/**
 * One world from the street to the whole Earth: when the globe
 * (`world-globe.ts`) is loaded, drawn and put to rest, how far the controls
 * reach meanwhile, and the hands-off run out and back (`zoomrun=<seconds>`).
 * Where the link is sure to show the globe, the globe comes first: its own
 * picture, then the land, then the city in it. With `on`, the page's default,
 * that is always so, and the city is never drawn alone unless the globe
 * fails. With `zoom` the city comes first near the ground. The programs of
 * each step are compiled ahead under the picture before it, and every step
 * cross-fades that picture. Light: it imports no globe code.
 *
 * @see world-trial.ts.md
 */
import { MOUSE, TOUCH, Vector3 } from "three";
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
import { createWorldStart, type WorldStart } from "./world-start.js";
import { readDownloads } from "./world-cost.js";
import {
  cityComesFirst,
  firstLevel,
  globeIsSure,
  nearSceneShown,
  nextLevel,
  wantsGlobe,
  zoomRunDistanceM,
  zoomRunReachesAtS,
  WORLD_HAND_OVER,
  type WorldLevel,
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
  /**
   * A first picture that is to have the land in it waits for the land this
   * long, then it comes without.
   */
  maxLandWaitMs: 6000,
  /** The city waits this long for its heights and for the land to be drawn. */
  maxCityWaitMs: 5000,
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
  /** Before the frame's haze: the city's new materials get the world's patch. */
  prepareCity(): void;
  /** Draws the frame; false: the city's own frame is still to be drawn. */
  draw(atMs: number): boolean;
  /** After the whole frame (the city's too): the switch's cross-fade. */
  afterFrame(atMs: number): void;
  /** Whether the next frame follows without anybody asking. */
  wantsFrame(): boolean;
  /**
   * The scene stands at another place on the Earth now; its new ground is
   * still to come. Nothing of the old place is drawn there meanwhile.
   */
  placeChanged(): void;
  /** The user's gesture ends the run. */
  tookCamera(): void;
  /**
   * Whether the next frame has none of the city in it: the globe draws, or
   * nothing yet, so the city's own shaders are not waited for.
   */
  drawsAlone(): boolean;
  /**
   * Whether the globe took part in the last frame: drawn, loading under the
   * city, or failing. That frame's time says nothing about the city.
   */
  globeTookPart(): boolean;
  /** Whether the last frame had the city in it. */
  showsCity(): boolean;
  /** `firstBuildingAtMs`: the page's time of the first frame with one. */
  perfSection(firstBuildingAtMs?: number): PerfSection;
  /** Frees the globe (AR needs the memory). */
  release(): void;
}

export interface WorldTrial extends WorldDrawer {
  /** The first load is done: the globe may take the line and processor. */
  start(): void;
  /**
   * The page's first refresh has ended, with a city or without one. Without
   * one no `start()` follows, so the globe stops waiting for it.
   */
  bootEnded(): void;
  /** Runs `run` once the globe is drawn with the city, or has failed. */
  whenDrawn(run: () => void): void;
  /** The link's distance while the camera is still to go there. */
  linkDistanceM(): number | undefined;
}

export interface WorldTrialOptions {
  readonly mode: WorldMode;
  readonly runSeconds: number | undefined;
  /**
   * The link's camera distance. The controls hold the camera near the city
   * until the globe stands (made, where it comes first; else drawn once);
   * then the camera goes there, unless the user moved it or a run drives it.
   */
  readonly standAtM: number | undefined;
  readonly parts: WorldParts;
  readonly loadGlobe: () => Promise<(o: WorldGlobeOptions) => WorldGlobe>;
  readonly globe: Omit<WorldGlobeOptions, "parts" | "groundBase">;
  readonly requestFrame: () => void;
}

/** The step to the next level, compiled under the frames that show the old. */
interface Rising {
  readonly to: WorldLevel;
  readonly ahead: CompileAhead;
  readonly fromMs: number;
  /** Compiled frames: both of the near scene's orders need one. */
  rounds: number;
}

/** What a level adds, for the log. */
const LEVEL_NOTES = ["without heights", "with the land", "with the city"];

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
  /** The page never shows the city alone, except after a failure. */
  const always = mode === "on";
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
   * load, not after it.
   */
  const early = globeIsSure({
    mode,
    runSeconds,
    standAtM: options.standAtM,
    savesData: options.globe.savesData === true,
  });
  /** The first load goes first: the globe takes little until it is over. */
  const besideLoad = () => early && !loadOver;
  let paceTimer: ReturnType<typeof setTimeout> | undefined;
  let lastUnderMs = Number.NEGATIVE_INFINITY;
  /** The early load is still to be finished. */
  let ahead = early;
  /** Loaded early and not shown yet: nobody zoomed out for it. */
  let unseen = early;
  /** What the globe's frames hold now. */
  let level: WorldLevel = 2;
  let rising: Rising | undefined;
  /** Since when the houses wait to come into a globe already shown. */
  let cityWaitsFrom: number | undefined;
  /** The land has been in once; finer tiles may move it again. */
  let landCame = false;
  /** The land did not come in time for the first picture. */
  let landLate = false;
  /** After a change of place: the ground of the place before. */
  let oldGround: ReturnType<WorldParts["terrain"]>;
  /** The camera stands out here before the globe is drawn; 0: it does not. */
  let openedAtM = 0;
  let firstGlobeAtMs: number | undefined;
  /** The last frame showed nothing at all, or the city in some way. */
  let drewNothing = false;
  let drewCity = false;
  /** The globe was drawn, loaded or failed in the last frame. */
  let globeInFrame = false;
  /** The page has drawn the city by itself: its own shaders are linked. */
  let ownDrawn = false;
  /** The globe's last frame before a city the page never drew itself. */
  let leaving = false;

  const note = (atMs: number, what: string) => {
    events.push({ atMs: Math.round(atMs * 10) / 10, what });
  };
  const distanceM = () => camera.position.distanceTo(controls.target);
  const housesIn = () => parts.city.children.length > 0;
  /**
   * The page opened near the ground: until its first houses are drawn, or the
   * camera goes out, nothing of the globe is asked for.
   */
  let cityFirst = early && !housesIn() && cityComesFirst(mode, distanceM());

  const show = (next: Stage, atMs: number) => {
    if (stage === next) return;
    stage = next;
    note(atMs, next);
    container.dataset["world"] = next;
    if (next === "globe") {
      unseen = false;
      firstGlobeAtMs ??= Math.round(performance.now());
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
          : Math.max(Math.min(own.maxDistance, WORLD_TRIAL.waitAtM), openedAtM);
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
    water: parts.groundWater,
    skyLight: () => parts.atmosphere.skyLight(),
  });

  const away = camera.position.clone();
  const standAt = (m: number) => {
    away.copy(camera.position).sub(controls.target).setLength(m);
    camera.position.copy(controls.target).add(away);
  };

  const standWhereTheLinkSays = (made: WorldGlobe) => {
    if (linkM === undefined) return;
    const m = Math.min(linkM, made.farthestM());
    if (m > distanceM()) standAt(m);
  };

  /**
   * Beside the first load a globe that is shown, or comes before the first
   * houses, is wanted at every distance.
   */
  const comesFirst = () =>
    besideLoad() && (stage === "globe" || (ahead && !housesIn()));
  const cityThere = () => loadOver || housesIn();
  /**
   * The city can stand here without the globe. A metre of play: a camera held
   * at the limit measures a hair more than the limit.
   */
  const cityReaches = (m: number) => m <= WORLD_TRIAL.waitAtM + 1;
  /** The city stands on its heights; without them it would float or sink. */
  const cityStands = () => started || parts.terrain() !== undefined;
  /** The new place's ground has not come: the held one is another place's. */
  const onOldGround = () => {
    if (parts.terrain() !== oldGround) oldGround = undefined;
    return oldGround !== undefined;
  };
  /**
   * Nothing can be shown yet: the globe is still to come, and the city is
   * too, or a dot from here, or never shown alone. The page's label says what
   * is awaited.
   */
  const blank = () =>
    ahead &&
    !cityFirst &&
    stage !== "globe" &&
    stage !== "failed" &&
    (always || !cityReaches(distanceM()) || !cityThere());

  let start: WorldStart | undefined;
  const land = new Vector3();
  /** Sky and a plain round Earth, from where the page will stand. */
  const drawStart = () => {
    start ??= createWorldStart(renderer);
    start.draw(
      camera,
      controls.target,
      Math.max(distanceM(), Math.min(linkM ?? 0, WORLD_TRIAL.runToM)),
      {
        land: groundBase.litNeutral(land),
        horizon: parts.fog.color,
        skyLight: parts.atmosphere.skyLight(),
      },
    );
  };
  const dropStart = () => {
    start?.dispose();
    start = undefined;
  };

  const dropRising = () => {
    rising?.ahead.dispose();
    rising = undefined;
    cityWaitsFrom = undefined;
  };

  const fail = (error: unknown) => {
    console.warn("The globe failed, the city stays:", error);
    const broken = globe;
    globe = undefined;
    compiling?.dispose();
    compiling = undefined;
    dropRising();
    ahead = leaving = false;
    openedAtM = 0;
    fade.dispose();
    dropStart();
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
        if (unseen) {
          // Before its first frame, so that it loads what is looked at.
          standWhereTheLinkSays(globe);
          openedAtM = distanceM();
        }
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

  /** An early globe that is loaded needs no first load for the run. */
  const runMayBegin = () => runQueued && (started || (early && !ahead));

  const beginRun = (atMs: number) => {
    if (!runMayBegin() || runSeconds === undefined) return;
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
   * The globe's programs: its frames compile, not draw, until what the level
   * shows (the land, or the globe's own picture) has come and all are ready;
   * a program that did not link fails the globe. Then the tables those
   * frames left empty are drawn again. True once done.
   */
  const compileUnder = (
    ready: WorldGlobe,
    m: number,
    atMs: number,
    late: boolean,
  ): boolean => {
    if (compiling === undefined) return true;
    compiling.frame(() => {
      ready.frame(m, false, level);
      fade.prepare();
    });
    // The land's tiles bring materials of their own, seconds after the
    // globe's sky and clouds.
    const linked = compiling.done();
    const { baseIn, landIn } = ready.loaded();
    const loaded = level === 0 ? baseIn : landIn;
    if (!(linked && loaded) && !late) return false;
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

  /** The level an unseen globe gets ready for; a new one compiles anew. */
  const aimAtLevel = (m: number, passedMs: number) => {
    // Land that is in is kept, however long the programs take.
    if (
      (level === 1 || always) &&
      !landCame &&
      passedMs >= WORLD_TRIAL.maxLandWaitMs
    ) {
      landLate = true;
    }
    // With the city on screen the globe comes up with it; where the city is
    // never alone, once the first load is over: before, that would hold the
    // first picture back.
    const cityIn = always
      ? loadOver && !landLate && !onOldGround()
      : cityThere();
    const withCity = !ahead || (cityIn && cityReaches(m));
    const next = withCity ? 2 : landLate ? 0 : firstLevel(m);
    if (next === level) return;
    level = next;
    lateFrom = undefined;
    compiling?.dispose();
    compiling = createCompileAhead(renderer);
  };

  /** True once the globe may be shown; until then it draws unseen. */
  const loadUnder = (ready: WorldGlobe, m: number, atMs: number): boolean => {
    loadingSince ??= atMs;
    const passedMs = atMs - loadingSince;
    landCame ||= ready.loaded().landIn;
    aimAtLevel(m, passedMs);
    // Beside the first load a globe that still waits for its land has no
    // longest wait: the line is shared, and it would come with a hole.
    if (!besideLoad() || level === 0 || (level === 1 && landCame)) {
      lateFrom ??= atMs;
    }
    const late =
      lateFrom !== undefined && atMs - lateFrom >= WORLD_TRIAL.maxLoadMs;
    if (fresh) {
      fresh = false;
      return false;
    }
    if (!compileUnder(ready, m, atMs, late)) return false;
    ready.frame(m, false, level);
    const settled =
      (blank() || passedMs >= WORLD_TRIAL.minLoadMs) &&
      (level < 2 || cityStands() || passedMs >= WORLD_TRIAL.maxCityWaitMs) &&
      ready.ready(level);
    if (!settled && !late) return false;
    loadingSince = lateFrom = undefined;
    ahead = false;
    return true;
  };

  /**
   * Brings the next level into a globe that is shown: its frames are only
   * compiled, before the shown one, until all their programs are ready.
   */
  const rise = (shown: WorldGlobe, m: number, atMs: number) => {
    if (level === 2) return;
    if (!nearSceneShown(m)) {
      if (rising?.to === 2) dropRising();
      // Out here the city waits for the camera, not for the land.
      cityWaitsFrom = undefined;
    } else if (cityThere()) {
      cityWaitsFrom ??= atMs;
    }
    if (rising === undefined) {
      const late =
        cityWaitsFrom !== undefined &&
        atMs - cityWaitsFrom >=
          (onOldGround() ? WORLD_TRIAL.maxLoadMs : WORLD_TRIAL.maxCityWaitMs);
      const to = nextLevel(level, {
        ...shown.loaded(),
        distanceM: m,
        cityIn: cityThere() && ((cityStands() && !onOldGround()) || late),
        late,
      });
      if (to === level) return;
      rising = {
        to,
        ahead: createCompileAhead(renderer),
        fromMs: atMs,
        rounds: 0,
      };
    }
    const { to, ahead: programs } = rising;
    programs.frame(() => {
      shown.frame(m, false, to);
    });
    rising.rounds += 1;
    // As before the first picture, a program that never gets ready ends the
    // wait: the step comes, and the driver finishes it in the frame.
    const linked = programs.done();
    const late = atMs - rising.fromMs >= WORLD_TRIAL.maxLoadMs;
    if (!(linked || late) || rising.rounds < 2) return;
    const failure = linked ? programs.failure() : null;
    if (failure !== null) throw new Error(failure);
    note(
      atMs,
      `${LEVEL_NOTES[to] ?? ""}, ${String(programs.seen())} programs compiled ahead`,
    );
    const waitsFrom = to === 2 ? undefined : cityWaitsFrom;
    dropRising();
    cityWaitsFrom = waitsFrom;
    level = to;
    if (!fade.fading()) fade.start(atMs);
  };

  /** The globe holds all the page can show from here. */
  const whole = (m: number) => level === 2 || (loadOver && !nearSceneShown(m));

  /**
   * Under a city on screen the globe keeps its pace also when a moving camera
   * asks for more frames. The shown Earth does not: it is the whole picture.
   */
  const waitsForPace = (atMs: number) => {
    if (!besideLoad() || blank()) return false;
    if (atMs - lastUnderMs < WORLD_TRIAL.besideLoadFrameMs) return true;
    lastUnderMs = atMs;
    return false;
  };

  /** Drawn under the city, in silence too. */
  const drawsUnder = () => globe !== undefined && loadingSince !== undefined;
  const drawsGlobe = () => stage === "globe" || drawsUnder();

  container.dataset["world"] = stage;
  if (always) show("loading", performance.now());
  if (runQueued) container.dataset["zoomrun"] = "waiting";
  steer();
  if (early && !cityFirst) fetchGlobe();

  return {
    driveCamera(atMs) {
      steer();
      advanceRun(atMs);
    },
    prepareCity() {
      groundBase.paintCity(parts.city);
    },
    draw(atMs) {
      const m = distanceM();
      markCrossings(m, atMs);
      // A globe that draws this frame shares the shadows out itself.
      parts.atmosphere.setCloudShadowShare(1);
      drewNothing = false;
      drewCity = true;
      globeInFrame = false;
      if (stage === "failed") return false;
      // Also while the city draws alone: at the switch nothing may jump.
      groundBase.follow(m);
      if (cityFirst) {
        if (!cityThere() && cityComesFirst(mode, m)) return false;
        // This frame draws the houses; the globe's code comes after it.
        cityFirst = false;
      }
      // An early load has no way out to wait for: the nearer distance counts.
      const wanted =
        comesFirst() || wantsGlobe(mode, m, stage === "globe" || unseen);
      if (wanted) leaving = false;
      // The globe draws once more, and the page then waits under its picture
      // for the shaders of the city's own frame.
      const waits = stage === "globe" && !ownDrawn && !leaving;
      if (!wanted && !ahead && waits) {
        leaving = true;
      } else if (!wanted && !ahead) {
        leaving = false;
        dropRising();
        if (stage === "globe" && !fade.fading()) fade.start(atMs);
        show("city", atMs);
        loadingSince = lateFrom = undefined;
        return false;
      }
      // After AR nobody waits for the globe: the city's first houses, which ask
      // for a frame, go before it.
      if (besideLoad() && !ahead && stage !== "globe" && !housesIn()) {
        return false;
      }
      /** The city's frame, or none at all. */
      const without = () => {
        if (!blank()) return false;
        // The globe's unseen frames may have drawn on the canvas.
        renderer.setRenderTarget(null);
        renderer.clear();
        drawStart();
        drewNothing = true;
        drewCity = false;
        return true;
      };
      if (globe === undefined) {
        showLoading(wanted, atMs);
        fetchGlobe();
        return without();
      }
      globeInFrame = true;
      try {
        if (stage !== "globe") {
          showLoading(wanted, atMs);
          if (waitsForPace(atMs)) return false;
          if (!loadUnder(globe, m, atMs)) return without();
          note(atMs, `first globe picture ${LEVEL_NOTES[level] ?? ""}`);
          show(wanted ? "globe" : "city", atMs);
          dropStart();
          if (!wanted) return false;
          if (!fade.fading()) fade.start(atMs);
        }
        // Before the shown frame, whose own level then stands in the globe.
        rise(globe, m, atMs);
        // One frame's passes are counted together.
        renderer.info.autoReset = false;
        renderer.info.reset();
        const programs = renderer.info.programs?.length ?? 0;
        globe.frame(m, true, level);
        drewCity = level === 2 && nearSceneShown(m);
        if (firstShown) {
          firstShown = false;
          const added = (renderer.info.programs?.length ?? 0) - programs;
          note(atMs, `first globe frame added ${String(added)} programs`);
        }
        if (whole(m)) {
          // First the distance: an orbit that waited starts from it.
          standWhereTheLinkSays(globe);
          linkM = undefined;
          tellWaiting();
        }
        return true;
      } catch (error) {
        // The globe may have shared the shadows out before it threw; the
        // city draws this very frame.
        parts.atmosphere.setCloudShadowShare(1);
        fail(error);
        drewCity = true;
        return false;
      }
    },
    afterFrame(atMs) {
      ownDrawn ||= drewCity && stage !== "globe" && housesIn();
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
        rising !== undefined ||
        (stage === "globe" && distanceM() < WORLD_HAND_OVER.blendToM);
      if (keeping) fade.keep();
    },
    wantsFrame: () =>
      (drawsGlobe() && !besideLoad()) ||
      // The first picture, and each step, at full speed.
      (drewNothing && drawsUnder()) ||
      rising !== undefined ||
      leaving ||
      fade.fading() ||
      run !== undefined ||
      runMayBegin(),
    // A globe that is leaving draws again as soon as the camera turns back out:
    // while frames are held for the city, no `draw` runs that could notice it.
    drawsAlone: () =>
      (stage === "globe" &&
        (!leaving || wantsGlobe(mode, distanceM(), true))) ||
      blank(),
    globeTookPart: () => globeInFrame,
    showsCity: () => drewCity,
    placeChanged() {
      if (!always || stage === "failed") return;
      oldGround = parts.terrain();
      landCame = landLate = false;
      if (globe === undefined) return;
      dropRising();
      const m = distanceM();
      if (stage === "globe" && firstLevel(m) === 0) {
        // From out here the globe's own picture is right at every place.
        level = 0;
      } else {
        // As at the start: the land first, unseen, then the city in it.
        ahead = true;
        loadingSince = lateFrom = undefined;
        openedAtM = m;
        show("loading", performance.now());
      }
      requestFrame();
    },
    tookCamera() {
      linkM = undefined;
      stopRun();
    },
    perfSection: (firstBuildingAtMs) => {
      const down = readDownloads(performance.getEntriesByType("resource"));
      const { geometries, textures } = renderer.info.memory;
      const at = (ms: number | undefined) =>
        ms === undefined ? "not yet" : `at ${String(Math.round(ms))} ms`;
      return {
        lines: [
          `world ${mode} · ${stage}`,
          `first globe picture ${at(firstGlobeAtMs)} · first building ${at(firstBuildingAtMs)}`,
          `downloaded ${(down.bytes / 1e6).toFixed(1)} MB in ${String(down.files)} files (${String(down.unread)} more without a readable size; the page's own requests, not the worker's)`,
          `GPU ${String(geometries)} geometries, ${String(textures)} textures (counts: the browser tells no sizes)`,
          ...events.map(({ atMs, what }) => `${what} at ${String(atMs)} ms`),
        ],
        json: {
          mode,
          stage,
          ...(runSeconds === undefined ? {} : { runSeconds }),
          firstGlobeAtMs: firstGlobeAtMs ?? null,
          firstBuildingAtMs:
            firstBuildingAtMs === undefined
              ? null
              : Math.round(firstBuildingAtMs),
          downloads: down,
          gpuMemory: { geometries, textures },
          events: [...events],
        },
      };
    },
    release() {
      stopRun();
      clearTimeout(paceTimer);
      linkM = undefined;
      generation += 1;
      fetching = false;
      loadingSince = lateFrom = undefined;
      // Back from AR an empty view waits for the globe, as at the start.
      ahead = unseen = always;
      leaving = landCame = landLate = false;
      dropRising();
      level = 2;
      openedAtM = 0;
      fresh = false;
      compiling?.dispose();
      compiling = undefined;
      fade.dispose();
      dropStart();
      const held = globe;
      globe = undefined;
      held?.dispose();
      groundBase.follow(undefined);
      parts.atmosphere.setCloudShadowShare(1);
      if (stage !== "failed") {
        show(always ? "loading" : "city", performance.now());
      }
      steer();
    },
    start() {
      started = true;
      loadIsOver();
    },
    bootEnded() {
      // With houses the load goes on: the cells around them, the forests.
      if (!loadOver && !housesIn()) loadIsOver();
    },
    linkDistanceM: () => linkM,
    whenDrawn(after) {
      const drawn = stage === "globe" && whole(distanceM());
      if (drawn || stage === "failed") after();
      else waiting.push(after);
    },
  };
}
