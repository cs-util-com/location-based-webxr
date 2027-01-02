/**
 * The visitor's stations, composed: the station guide
 * (`station-guide.ts`), the story panel (`scene-view.ts`), the AR stage
 * (`scene-stage.ts`) and the one sound channel (`scene-audio.ts`), wired to
 * the page's session object, store and seams. Glue: the behaviour lives in
 * those modules and is tested there; the e2e suite drives this composition
 * (`playwright-tests/stations.spec.js`). The walk's sheet, its away block
 * and its toasts are drawn from here too,
 * from the guide's `view()` and the store's walk (`walk-sheet-model.ts`).
 * So are the radar and the precision chip (`walk-radar.ts`), the direction
 * words' memory (`walk-direction.ts`) and the `?debug=1` lines for both
 * the radar's draw time and the frame time.
 */

import {
  selectAlignmentMatrix,
  selectGpsPositions,
  selectTrackingQuality,
  selectZeroReference,
} from "gps-plus-slam-app-framework/state";
import type {
  TourAsset,
  TourManifest,
  TourStation,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import type { Object3D } from "three";
import { TOUR_MAX_IMAGE_PIXELS } from "gps-plus-slam-app-framework/ar/tour-media";
import { decodeFrameTexture } from "gps-plus-slam-app-framework/visualization/frame-texture-decoder";
import { registerFrameUpdate } from "gps-plus-slam-app-framework/ar/frame-loop";
import { bearingDeltaDeg } from "gps-plus-slam-app-framework/utils/bearing-degrees";

import type { ViewerMode } from "./mode.js";
import {
  selectStationContentShown,
  selectWalkChipKind,
  type WalkChipKind,
} from "./visitor-guide-slice.js";
import { pictureProblem } from "./image-cap.js";
import { createKeyedChain } from "gps-plus-slam-app-framework/utils/keyed-chain";
import { createBreadcrumbTrail } from "./breadcrumbs.js";
import { createWalkFocusCues, type WalkFocusCue } from "./walk-focus-cues.js";
import { startWalkHuds } from "./walk-hud.js";
import { gateAllowsPlacement } from "./scan-gate.js";
import { createFreeItems } from "./free-items.js";
import { createSceneAudio } from "./scene-audio.js";
import {
  createSceneStage,
  type SceneStage,
  type SceneStageDeps,
} from "./scene-stage.js";
import {
  createSceneView,
  type SceneView,
  type SceneViewDom,
} from "./scene-view.js";
import type { TourViewerSeams } from "./seams.js";
import {
  focusedSceneAudio,
  storyVideoVoice,
  type VoiceFocus,
} from "./voice-focus.js";
import type { SelectTargetRay } from "gps-plus-slam-app-framework/ar";
import type { TourCharacter } from "gps-plus-slam-app-framework/ar/tour-characters";
import {
  wireStationGuide,
  type GuideView,
  type StationGuideDeps,
  type StationGuideDom,
  type StationTour,
} from "./station-guide.js";
import { createFigureMemo } from "./figure-memo.js";
import { createStationPrefetch, decodeFigure } from "./station-prefetch.js";
import { alignmentReady, codeLinedUp, isPlacementReady } from "./tour-flow.js";
import type {
  TourViewerSession,
  TourViewerStore,
} from "./tour-viewer-session.js";
import { selectManifestStatus } from "./viewer-session-slice.js";
import { visitorPosition } from "./visitor-position.js";
import { visitorStartView } from "./visitor-start.js";
import {
  selectWalkKept,
  selectWalkProgress,
  selectWalkSheet,
  selectWelcomePending,
  sheetSet,
  walkRestarted,
  welcomeSet,
} from "./visitor-walk-slice.js";
import {
  wireWalkSheet,
  type WalkSheetDom,
  type WalkSheetView,
} from "./walk-sheet.js";
import {
  awayModel,
  walkHasProgress,
  walkSheetModel,
  type WalkSheetDirection,
} from "./walk-sheet-model.js";
import type { WalkToast } from "./walk-toast.js";
import { createWalkDirections } from "./walk-direction.js";
import {
  wireWalkEdgePill,
  type WalkEdgePillDom,
  type WalkEdgePillView,
} from "./walk-edge-pill.js";
import { walkRadarFovDeg } from "./walk-radar-model.js";
import { stationTitle } from "./station-run.js";
import { beckonNext } from "./character-views.js";
import type { CharacterBeckon } from "./character-look.js";
import { createRollingWindow, type RollingWindow } from "./rolling-window.js";
import { reducedMotionReader } from "./reduced-motion.js";
import {
  sampleFrameTimes,
  walkRadarDebugLines,
  wireWalkRadar,
  type WalkRadarDom,
  type WalkRadarView,
} from "./walk-radar.js";

/** Said once when a visitor comes back into AR with progress. */
const WELCOME_BACK = "Welcome back - your progress is kept.";

/** Asked before a walk's progress goes. */
const START_OVER =
  "Start over? Every station you found or skipped is to find again.";

/** Whether `progress` is the walk of the tour with these stations: a
 *  closed tour's walk stays in the store until the guide's next run. */
function walkOfTour(
  progress: { readonly stations: readonly { readonly id: string }[] },
  stations: readonly { readonly id: string }[],
): boolean {
  return (
    progress.stations.length === stations.length &&
    progress.stations.every((s, i) => s.id === stations[i]?.id)
  );
}

/**
 * Whether the visitor's stations may be offered now: a visitor's running
 * session whose scan gate allows placement. (The stations once also
 * waited for the compass wait; a code's rotation now stands from its first
 * lock, `viewer-vote-sink.ts` `VIEWER_SOFT_TRIM`.) Offered, they are found
 * on the alignment's position while it is ready (`tour-flow.ts`
 * `alignmentReady`, re-read by the guide each tick) and on the fresh
 * device fix while it is not, since the alignment is the identity from the
 * first fix. Pointed at, guided to and given a figure they are only once
 * the AR entry's alignment was ready (a heading; the guide latches it).
 */
export function stationPlacementAllowed(
  ctx: Pick<TourViewerSession, "placementUnsubscribe" | "scanGate">,
  mode: ViewerMode,
): boolean {
  return (
    mode === "visitor" &&
    ctx.placementUnsubscribe !== null &&
    gateAllowsPlacement(ctx.scanGate)
  );
}

/**
 * What the station guide reads of the alignment each tick: whether a code
 * lined it up (the viewer pipeline's voted locks this AR entry,
 * `tour-flow.ts` `codeLinedUp`), whether it is ready to be judged by
 * (`alignmentReady`, the readiness the walk's photos wait for), and
 * whether the tracking report reads ready (`isPlacementReady`; a lined-up
 * code's votes feed it too, so the guide latches its heading on it only
 * while no code is lined up). Nothing else: the radar's north is
 * confirmed only by the alignment's own confidence, never by a sensor
 * (a compass) read here directly.
 */
export function stationAlignmentSignals(
  ctx: Pick<TourViewerSession, "viewerLockedText" | "viewerVotedLocks">,
  arStore: Pick<TourViewerStore, "getState">,
): {
  codeLinedUp: () => boolean;
  alignmentReady: () => boolean;
  trackingReady: () => boolean;
} {
  const votes = () => ({
    lockedText: ctx.viewerLockedText,
    votedLocks: ctx.viewerVotedLocks,
  });
  return {
    codeLinedUp: () => codeLinedUp(votes()),
    alignmentReady: () =>
      alignmentReady(selectTrackingQuality(arStore.getState()), votes()),
    trackingReady: () =>
      isPlacementReady(selectTrackingQuality(arStore.getState())),
  };
}

/** Properties, not methods: they are handed to the hooks object unbound. */
export interface VisitorStations {
  /** Re-judge (a store change, a camera frame). */
  tick: () => void;
  /** Read one of the open tour's entries through the stations' cache: the
   *  station content's photos (`viewer-placement.ts`) share it. */
  loadContent: (path: string) => Promise<Blob>;
  codeLocked: (levelId: string) => void;
  /** Inside the "Start the tour" tap. */
  unlockAudio: () => void;
  /** The AR session ended or the tour closed: the story stops and the HUD
   *  goes; the progress stays with the open tour (a new tour starts anew). */
  stop: () => void;
  /** The visitor has progress on the open tour:
   *  the start page shows it, and the start reads "Back to the tour". */
  progressKept: () => boolean;
  /** The open tour's progress on the start page, or nothing there: called
   *  when a tour settled, whose walk the phone may have kept. */
  showProgress: () => void;
  /** The walk's sheet shows now: the guide runs. */
  walkShown: () => boolean;
  /** The `?debug=1` lines: the radar's draw time and the frame time; empty without a radar. */
  debugLines: () => string[];
  /** A visitor's tap in AR: true when it hit the standing character of a
   *  story step (his voice plays or stops, the bubble view's bubble shuts
   *  or opens), so no other tap target takes it. */
  characterTapped: (tap: SelectTargetRay | null) => boolean;
}

/**
 * Each station's direction from the guide's view: the angle from straight ahead and the word with its hysteresis.
 * None without a heading, and none while the chip says the position is
 * not one to point from (too weak, none, lost, pending): the words stand
 * where a distance does, and a frozen radar points nowhere new.
 */
export function walkDirectionsOf(
  view: Pick<GuideView, "bearings" | "headingDeg">,
  chip: WalkChipKind,
  memory: ReturnType<typeof createWalkDirections>,
): Map<string, WalkSheetDirection> {
  const out = new Map<string, WalkSheetDirection>();
  const heading = view.headingDeg;
  if (heading === null || (chip !== "code" && chip !== "gps")) {
    memory.reset();
    return out;
  }
  for (const [id, bearing] of view.bearings) {
    const angleDeg = bearingDeltaDeg(bearing, heading);
    const word = memory.of(id, angleDeg);
    if (word !== null) out.set(id, { word, angleDeg });
  }
  return out;
}

export function wireVisitorStations(deps: {
  ctx: TourViewerSession;
  mode: ViewerMode;
  arStore: TourViewerStore;
  /** The page's one voice channel, shared with the narrated texts. */
  focus: VoiceFocus;
  seams: Pick<
    TourViewerSeams,
    | "getScene"
    | "getStationAnchorParent"
    | "getArPose"
    | "createWayfindingHud"
    | "createAudioElement"
    | "xrProjection0"
    | "getViewerCamera"
    | "pickObjectInView"
  >;
  dom: {
    guide: StationGuideDom;
    scene: SceneViewDom;
    skipButton: HTMLButtonElement;
    continueButton: HTMLButtonElement;
    playNextButton: HTMLButtonElement;
    doc: Document;
  };
  now: () => number;
  schedule: (fn: () => void, ms: number) => () => void;
  /** The stations as the guide reads them: the test switch
   *  `?relocate=here` hands over the moved ones (the same the content
   *  placement draws, `tour-relocation.ts`), or null while they are held
   *  back for the first fix. Absent: the file's stations. */
  stationsOf?: (
    stations: readonly TourStation[],
  ) => readonly TourStation[] | null;
  /** The walk's sheet and its toast; absent: no sheet
   *  (the line and the skip button alone, as before). */
  walk?: {
    dom: WalkSheetDom;
    toast: WalkToast;
    /** The sheet came or went: the AR status re-routes its sentence
     *  (a placement wait gives way to a shown walk). */
    onShownChange?: () => void;
    /** Asks the visitor before their progress goes; false keeps it. */
    confirm: (question: string) => boolean;
    /** The visitor started over: the start no longer says "Back to the
     *  tour". */
    onStartedOver: () => void;
    /** The radar and the precision chip; absent: none.
     *  Its canvas is an element: its size is observed. */
    radar?: WalkRadarDom & { readonly canvas: Element };
    /** The focus's edge pill; absent: none. */
    edgePill?: WalkEdgePillDom;
  };
}): VisitorStations {
  const { ctx, arStore, seams, dom } = deps;
  const objectUrls = {
    create: (blob: Blob) => URL.createObjectURL(blob),
    revoke: (url: string) => {
      URL.revokeObjectURL(url);
    },
  };
  const audio = createSceneAudio({
    createElement: () => seams.createAudioElement(),
    objectUrls,
  });
  // The open tour's assets by id, built once per manifest (they were
  // once rebuilt on every read).
  let indexed: { manifest: unknown; byId: Map<string, TourAsset> } | null =
    null;
  const assetsById = (): ReadonlyMap<string, TourAsset> => {
    const manifest = ctx.tourDocument.manifest();
    if (indexed?.manifest !== manifest) {
      indexed = {
        manifest,
        byId: new Map((manifest?.assets ?? []).map((a) => [a.id, a])),
      };
    }
    return indexed.byId;
  };
  // The open tour's declared characters by id, likewise once per manifest.
  const charactersById = declaredCharactersOf(() =>
    ctx.tourDocument.manifest(),
  );
  // Media are read ahead as the visitor approaches (`station-prefetch.ts`),
  // and the story's own reads go through the same cache. The cache lives
  // with the open tour's manifest: kept across AR sessions, dropped when
  // the tour closes or another opens.
  const prefetch = createStationPrefetch({
    assets: assetsById,
    characters: charactersById,
    tour: () => ctx.tourDocument.manifest(),
    read: (path) => {
      const session = ctx.session;
      if (session === null) return Promise.reject(new Error("no tour open"));
      return session.loadContentEntry(path);
    },
  });
  // The decode cap: one figure decoded at a time, a large one scaled down.
  const decodes = createKeyedChain();
  // A figure coming back stands from his first painting (`figure-memo.ts`).
  const figures = createFigureMemo();
  // The breadcrumbs, the focus's beacon and ring, and where figures stand.
  const marks = wireSceneMarks(seams);
  // The guide is created below; the stage reads its poses late. The
  // figure's pose waits for a heading (`figurePoseOf`): the stage parks the figure and the story says so.
  let poseOf: (id: string) => ReturnType<typeof guide.poseOf> = () => null;
  const makeStage = (): SceneStage =>
    createSceneStage({
      ...marks.stageScene,
      poseOf: (id) => poseOf(id),
      // The figure measured from its own header, and the
      // decoder holds the same cap again.
      decodeTexture: (blob) =>
        decodes.run("figure", () =>
          decodeFigure(blob, (b, divisor) =>
            decodeFrameTexture(b, divisor, {
              maxPixels: TOUR_MAX_IMAGE_PIXELS,
            }),
          ),
        ),
      figures,
      // The figure fades with its station's content (`follow` below).
      now: deps.now,
      registerFrame: registerFrameUpdate,
      // A character look turns and opens to the visitor's camera, and
      // beckons along the walk (two-stations).
      getCamera: () => seams.getViewerCamera(),
      beckonOf: (id) => beckonOf(id),
    });
  const stage = makeStage();
  // What a station shows that no story brings: a visitor's alone.
  const free = createFreeItems({
    tour: () => ctx.tourDocument.manifest(),
    characters: charactersById,
    assets: assetsById,
    loadAsset: (path) => prefetch.load(path),
    makeStage,
    focus: deps.focus,
    checkPicture: (blob) => pictureProblem(blob),
    pick: (targets, tap) => seams.pickObjectInView(targets, tap),
    sayFailure: sayFailureInToast(deps.walk?.toast),
  });
  // The sheet is drawn after a guide call, never from inside one.
  /** The picker the guide last spoke of (`view.choosing()`). */
  let choosingShown: string | null = null;
  const calls = createCallGuard(() => {
    renderSheet();
  });
  const voiceHeld = (hold: boolean): void => {
    view.holdVoice(hold);
  };
  const view = createSceneView({
    dom: dom.scene,
    // A getter: the open tour's assets, read when a step needs one.
    get assets() {
      return assetsById();
    },
    get characters() {
      return charactersById();
    },
    loadAsset: (path) => prefetch.load(path),
    audio: focusedSceneAudio(audio, deps.focus, voiceHeld),
    videoVoice: storyVideoVoice(dom.scene.video, deps.focus, voiceHeld),
    stage,
    checkPicture: (blob) => pictureProblem(blob),
    createChoiceButton: (label, onClick) => {
      const button = dom.doc.createElement("button");
      button.type = "button";
      button.className = "btn";
      button.textContent = label;
      button.dataset["testid"] = "scene-choice";
      button.addEventListener("click", onClick);
      return button;
    },
    // The sheet holding the panel opens with the render, and a hidden
    // element takes no focus.
    focusChoice: (button) => {
      calls.after(() => {
        (button as HTMLElement).focus();
      });
    },
    schedule: deps.schedule,
    objectUrls,
    onStoryEnd: (stationId) => {
      calls.during(() => {
        guide.storyEnded(stationId);
      });
    },
    // A story's step changed, or it ended: its dots and the peek follow,
    // after the guide call it happened in (never a half-made view).
    onChange: () => {
      calls.request();
      // A story tapped at the picker changes what the guide's line and end
      // control say; they must not wait for the next position.
      const choosing = view.choosing();
      if (choosing === choosingShown) return;
      choosingShown = choosing;
      calls.after(() => {
        calls.during(() => {
          guide.tick();
        });
      });
    },
    // A reached world block stands from now on (B2b): kept with the
    // walk, through the guide's call (it may be the one starting the walk).
    onBlockShown: (stationId, blockId) => {
      guide.blockShown(stationId, blockId);
    },
    // A failure the hidden panel cannot show: in the walk's toast.
    sayFailure: sayFailureInToast(deps.walk?.toast),
  });
  /** The open tour's stations as the guide reads them. */
  function guideTour(): StationTour | null {
    const manifest = ctx.tourDocument.manifest();
    if (
      selectManifestStatus(ctx.store.getState()) !== "settled" ||
      manifest === null
    ) {
      return null;
    }
    const stations =
      deps.stationsOf === undefined
        ? manifest.stations
        : deps.stationsOf(manifest.stations);
    if (stations === null) return null;
    return { stations, order: manifest.order, assets: assetsById() };
  }
  const guide = wireStationGuide({
    dom: dom.guide,
    tour: guideTour,
    placementAllowed: () => stationPlacementAllowed(ctx, deps.mode),
    zero: () => selectZeroReference(arStore.getState()),
    visitor: () => {
      const state = arStore.getState();
      return visitorPosition({
        alignment: selectAlignmentMatrix(state),
        arPose: seams.getArPose(),
        gpsPositions: selectGpsPositions(state),
        zero: selectZeroReference(state),
      });
    },
    ...stationAlignmentSignals(ctx, arStore),
    // Two HUDs: the focus in the walk's orange, larger, the others white
    // (`walk-hud.ts`).
    startHud: (getTargets, focusId) =>
      startWalkHuds({
        create: (options) => seams.createWayfindingHud(options),
        targets: getTargets,
        focusId,
      }),
    now: deps.now,
    // The present station: judged here, drawn per station.
    guideStore: arStore,
    // The visitor's walk: in the page's store too.
    walkStore: arStore,
    onFound: (station) => {
      view.offer(station);
    },
    onApproach: (station, distanceM, activateM) => {
      prefetch.approach(station, distanceM, activateM);
    },
    onDone: (stationId) => {
      prefetch.done(stationId);
    },
    // A station brought back after its skip settled is read ahead again.
    onUndone: (stationId) => {
      prefetch.undone(stationId);
    },
    // The story the visitor may end is the one playing.
    storyPlaying: () => view.playing(),
    storyChoosing: () => view.choosing(),
    onUpcoming: (station) => {
      prefetch.ahead(station);
    },
    onEndStory: (stationId) => {
      view.end(stationId);
    },
    onVisitor: (nue) => {
      stage.faceVisitor(nue);
      free.faceVisitor(nue);
    },
    onGuide: marks.onGuide,
    onFocusCue: marks.onFocusCue,
  });
  poseOf = (id) => guide.figurePoseOf(id);

  /** Where the character at `stationId` beckons: the walk's one next
   *  station (`beckonNext`), as an NUE offset from his own pose; none
   *  while either pose is unknown. */
  function beckonOf(stationId: string): CharacterBeckon | null {
    const tour = guideTour();
    const progress = selectWalkProgress(arStore.getState());
    if (tour === null || progress === null) return null;
    if (!walkOfTour(progress, tour.stations)) return null;
    const nextId = beckonNext(progress, stationId);
    const next = tour.stations.find((s) => s.id === nextId);
    if (nextId === null || next === undefined) return null;
    const here = guide.figurePoseOf(stationId);
    const there = guide.poseOf(nextId);
    if (here === null || there === null) return null;
    return {
      dx: there.positionNue[0] - here.positionNue[0],
      dz: there.positionNue[2] - here.positionNue[2],
      title: stationTitle(next),
    };
  }

  const walk = deps.walk;
  /** The note last said in the toast (it lasts 6 s in the store): the
   *  toast's dedup, a DOM resource like the toast's own (`walk-toast.ts`),
   *  not walk state any view reads. */
  let saidNote: string | null = null;
  /** What the last render drew (the sheet shown or not): a mirror of the
   *  DOM, read by the status and compared to call `onShownChange`. */
  let sheetShown = false;
  /** Each station's direction word, held by its hysteresis: a view
   *  resource like the sheet's DOM, reset with the session. */
  const directionMemory = createWalkDirections();
  const win = dom.doc.defaultView;
  /** The frame time over the last 2 s, for `?debug=1`. */
  const frames = createRollingWindow();
  const radarDom = walk?.radar;
  const radarView: WalkRadarView | null =
    radarDom === undefined || win === null
      ? null
      : wireWalkRadar({
          dom: radarDom,
          now: () => win.performance.now(),
          // A real timer: the trailing draw is the radar's own clock, not
          // a step an e2e fires.
          setTimer: (fn, ms) => win.setTimeout(fn, ms),
          clearTimer: (handle) => {
            win.clearTimeout(handle as number);
          },
          projection0: () => seams.xrProjection0(),
          aspect: () => win.innerWidth / win.innerHeight,
          devicePixelRatio: () => win.devicePixelRatio,
          reduceMotion: reducedMotionReader(win),
          observeSize: (onChange) => {
            const Observer = win.ResizeObserver as
              typeof ResizeObserver | undefined;
            if (Observer === undefined) return;
            new Observer(() => {
              onChange();
            }).observe(radarDom.canvas);
          },
        });
  const pillView: WalkEdgePillView | null =
    walk?.edgePill === undefined ? null : wireWalkEdgePill(walk.edgePill);
  /** The frame-time sampler of this AR session: registered with the
   *  session's first radar render, since a session's end clears the
   *  frame loop's callbacks (`resetWebXRState`). */
  let unregisterFrames: (() => void) | null = null;
  function sampleFrames(): void {
    if (unregisterFrames !== null || win === null) return;
    unregisterFrames = sampleFrameTimes(
      registerFrameUpdate,
      () => win.performance.now(),
      frames,
    );
  }
  const sheetView: WalkSheetView | null =
    walk === undefined
      ? null
      : wireWalkSheet({
          dom: walk.dom,
          sheet: () => selectWalkSheet(arStore.getState()),
          setSheet: (sheet) => {
            arStore.dispatch(sheetSet(sheet));
            renderSheet();
          },
          keepListening: () => {
            calls.during(() => {
              guide.cancelAsk();
            });
            renderSheet();
          },
          rowTapped: (stationId, tap) => {
            calls.during(() => {
              guide.rowTapped(stationId, tap);
            });
            renderSheet();
          },
        });

  /** The open tour's walk with progress, or null (the away block's, and
   *  the start's "Back to the tour"). */
  function keptWalk(): {
    tour: StationTour;
    progress: NonNullable<ReturnType<typeof selectWalkProgress>>;
  } | null {
    const tour = guideTour();
    const progress = selectWalkProgress(arStore.getState());
    if (tour === null || progress === null) return null;
    if (!walkOfTour(progress, tour.stations)) return null;
    return walkHasProgress(progress) ? { tour, progress } : null;
  }

  function markShown(shown: boolean): void {
    if (shown === sheetShown) return;
    sheetShown = shown;
    walk?.onShownChange?.();
  }

  /** The sheet, from the guide's view and the store's walk: hidden while
   *  the guide does not run, and the away block in its place outside AR. */
  function renderSheet(): void {
    if (sheetView === null || walk === undefined) return;
    const guideView = guide.view();
    const tour = guideTour();
    const state = arStore.getState();
    const progress = selectWalkProgress(state);
    if (guideView === null || tour === null || progress === null) {
      sheetView.render(null, NO_SHEET);
      radarView?.render(null);
      pillView?.render(null);
      markShown(false);
      return;
    }
    const chip = selectWalkChipKind(state);
    // The story waits while the visitor is asked whether to end it.
    view.holdStep(guideView.end?.kind === "end");
    const playing = view.playing();
    const sheet = selectWalkSheet(state);
    const directions = walkDirectionsOf(guideView, chip, directionMemory);
    const model = walkSheetModel({
      stations: tour.stations,
      order: tour.order,
      tourTitle: visitorStartView(ctx.tourDocument.manifest()).title,
      progress,
      view: guideView,
      story:
        playing === null
          ? null
          : { stationId: playing, choosing: view.choosing() === playing },
      sheet,
      directions,
    });
    // The radar draws the list's stations.
    if (radarView !== null) sampleFrames();
    radarView?.render({
      stations: model.list.rows,
      order: tour.order,
      kind: chip,
      accuracyM: guideView.accuracyM,
      // The radar's own heading: the content's frame from its first
      // frame, provisional until confirmed (the arrows keep the latch).
      live: {
        bearings: guideView.bearings,
        distances: guideView.distances,
        headingDeg: guideView.radarHeadingDeg,
        headingConfirmed: guideView.headingConfirmed,
      },
      snapshot: guideView.snapshot,
    });
    sheetView.render(model, {
      sheet,
      quick: guideView.quick,
      end: guideView.end,
      position: guideView.position,
      story:
        playing === null
          ? null
          : {
              stationId: playing,
              progress: view.progress(),
              choosing: view.choosing() === playing,
            },
    });
    renderPill(guideView, tour, directions, sheet === "list", playing !== null);
    sheetView.renderAway(null);
    markShown(true);
    // What a skip did is said once (the prototype: a toast, not the line), and the
    // welcome back with it: one render's words are one toast.
    const words: string[] = [];
    if (guideView.note !== saidNote) {
      saidNote = guideView.note;
      if (guideView.note !== null) words.push(guideView.note);
    }
    if (selectWelcomePending(state)) {
      arStore.dispatch(welcomeSet(false));
      words.push(WELCOME_BACK);
      // Only the toast says it, and its root is aria-hidden.
      walk.toast.announce(WELCOME_BACK);
    }
    walk.toast.say(words);
  }

  /** The focus's edge pill: its title, its distance while the guide shows
   *  one, and its direction (the words' memory, as the sheet's). */
  function renderPill(
    guideView: GuideView,
    tour: StationTour,
    directions: ReadonlyMap<string, WalkSheetDirection>,
    listOpen: boolean,
    storyPlaying: boolean,
  ): void {
    if (pillView === null || win === null) return;
    const id = guideView.focusId;
    const station =
      id === null ? undefined : tour.stations.find((s) => s.id === id);
    if (id === null || station === undefined) {
      pillView.render(null);
      return;
    }
    const direction = directions.get(id);
    const d = guideView.distances.get(id);
    pillView.render({
      title: stationTitle(station),
      distanceM:
        guideView.position === "distance" && d !== undefined ? d : null,
      angleDeg: direction?.angleDeg ?? null,
      word: direction?.word ?? null,
      fovDeg: walkRadarFovDeg(
        seams.xrProjection0(),
        win.innerWidth / win.innerHeight,
      ),
      listOpen,
      storyPlaying,
    });
  }

  /** Outside AR: the walk's progress on the start page. */
  function renderAway(): void {
    if (sheetView === null) return;
    const kept = keptWalk();
    sheetView.renderAway(
      kept === null
        ? null
        : awayModel({
            stations: kept.tour.stations,
            order: kept.tour.order,
            progress: kept.progress,
            kept: selectWalkKept(arStore.getState()),
          }),
    );
  }

  /** "Start over" on the start page. */
  function startOver(): void {
    if (walk === undefined || !walk.confirm(START_OVER)) return;
    const stationIds = keptWalk()?.progress.stations.map((s) => s.id) ?? [];
    arStore.dispatch(walkRestarted());
    // Their media are read ahead again.
    for (const id of stationIds) prefetch.undone(id);
    renderAway();
    walk.onStartedOver();
  }
  walk?.dom.away.startOver.addEventListener("click", startOver);

  /** A tap on the skip button or the story card's end control: the guide
   *  does the action the tapped control carries. */
  function quickTapped(control: { readonly dataset: DOMStringMap }): void {
    calls.during(() => {
      guide.skipTapped(control);
    });
    renderSheet();
  }

  dom.skipButton.addEventListener("click", () => {
    quickTapped(dom.skipButton);
  });
  const storyEnd = walk?.dom.storyEnd;
  storyEnd?.addEventListener("click", () => {
    quickTapped(storyEnd);
  });
  dom.continueButton.addEventListener("click", () => {
    view.continueTapped();
  });
  dom.playNextButton.addEventListener("click", () => {
    view.playNextNow();
  });
  // His portrait in the card is his tap target too (the portrait view).
  wirePortraitTap(dom.scene.portrait, view);

  const storyCharacterTapped = characterTapOf({
    stage,
    pick: (targets, tap) => seams.pickObjectInView(targets, tap),
    view,
  });

  return {
    tick: () => {
      calls.during(() => {
        guide.tick();
      });
      // The figure shows only where its station's content does.
      const isShown = (id: string): boolean =>
        selectStationContentShown(arStore.getState(), id);
      stage.follow(isShown);
      free.follow((id) => deps.mode === "visitor" && isShown(id));
      renderSheet();
    },
    loadContent: (path) => prefetch.load(path),
    // A lock only improved the position: the guide re-judges now.
    codeLocked: () => {
      calls.during(() => {
        guide.codeLocked();
      });
      renderSheet();
    },
    unlockAudio: () => {
      audio.unlock();
    },
    stop: () => {
      calls.during(() => {
        view.stopAll();
        guide.endSession();
      });
      free.stop();
      figures.clear();
      // A tour close has already dropped the manifest: the cache goes now;
      // a session end keeps it for the next session.
      prefetch.sync();
      // The sheet goes with the session; the progress shows on the start
      // page, and the next entry welcomes the visitor back at
      // the peek, as the prototype does, even when the list was open on leaving.
      saidNote = null;
      directionMemory.reset();
      radarView?.reset();
      unregisterFrames?.();
      unregisterFrames = null;
      frames.reset();
      arStore.dispatch(welcomeSet(keptWalk() !== null));
      arStore.dispatch(sheetSet("peek"));
      renderSheet();
      renderAway();
    },
    progressKept: () => keptWalk() !== null,
    showProgress: renderAway,
    walkShown: () => sheetShown,
    debugLines: () => [
      ...(win === null
        ? []
        : walkDebugLines(deps.mode, radarView, frames, win.performance.now())),
      ...view.debugLines(),
    ],
    characterTapped: (tap) => storyCharacterTapped(tap) || free.tapped(tap),
  };
}

/**
 * The visitor's station-tied marks in the scene, wired to the page's
 * seams: the breadcrumbs, the focus's beacon and ring
 * (`walk-focus-cues.ts`), and where a story's figure stands
 * (`stageScene`, spread into every scene stage). In an AR visit the
 * beacon and ring stand as a deferred anchor of their own, and a figure
 * shares its station's, under the station anchor parent (the AR world
 * group; null in the e2e fakes, which keep all of them on the scene root).
 * The breadcrumbs stay on the scene root and are laid towards the focus as
 * its beacon stands (`WalkFocusCues.shownAt`), so they never lead past a
 * beacon that holds its place in view.
 */
export function wireSceneMarks(
  seams: Pick<TourViewerSeams, "getScene" | "getStationAnchorParent">,
): {
  readonly stageScene: Pick<SceneStageDeps, "getScene" | "getAnchorParent">;
  onGuide: NonNullable<StationGuideDeps["onGuide"]>;
  onFocusCue: (cue: WalkFocusCue | null) => void;
} {
  const stageScene = {
    getScene: () => seams.getScene(),
    getAnchorParent: () => seams.getStationAnchorParent(),
  };
  const breadcrumbs = createBreadcrumbTrail({ getScene: stageScene.getScene });
  const focusCues = createWalkFocusCues(stageScene);
  return {
    stageScene,
    onGuide: (visitor, target) => {
      breadcrumbs.update(
        visitor,
        target === null
          ? null
          : { ...target, to: focusCues.shownAt(target.id, target.to) },
      );
    },
    onFocusCue: (cue) => {
      focusCues.update(cue);
    },
  };
}

/**
 * The visitor's AR tap on the story's character: cast at the parts of
 * him that show (`stage.characterTapTargets`, so a hidden bubble or
 * pop-up takes no tap), handed to the story when one is hit. True when
 * the story took it (his voice plays or stops, the bubble view's bubble
 * shuts or opens); nothing is cast while none of him stands.
 */
export function characterTapOf(deps: {
  readonly stage: Pick<SceneStage, "characterTapTargets">;
  pick(
    targets: ReadonlyMap<string, Object3D>,
    tap: SelectTargetRay | null,
  ): string | null;
  readonly view: Pick<SceneView, "characterTapped">;
}): (tap: SelectTargetRay | null) => boolean {
  return (tap) => {
    const parts = deps.stage.characterTapTargets();
    if (parts.length === 0) return false;
    const targets = new Map(
      parts.map((part, i) => [`character-${String(i)}`, part] as const),
    );
    return deps.pick(targets, tap) !== null && deps.view.characterTapped();
  };
}

/** A failure the story's hidden panel cannot show (his voice, tapped
 *  after his story, could not play): shown in the walk's toast and
 *  announced, as the toast's root is aria-hidden. No toast (no walk
 *  sheet): not said. */
export function sayFailureInToast(
  toast: Pick<WalkToast, "say" | "announce"> | undefined,
): (text: string) => void {
  return (text) => {
    toast?.say([text]);
    toast?.announce(text);
  };
}

/** His portrait in the card (the portrait view) takes a click as a tap
 *  on him; a page without one wires nothing. */
export function wirePortraitTap(
  portrait: unknown,
  view: Pick<SceneView, "characterTapped">,
): void {
  if (
    typeof portrait !== "object" ||
    portrait === null ||
    typeof (portrait as Partial<EventTarget>).addEventListener !== "function"
  ) {
    return;
  }
  (portrait as EventTarget).addEventListener("click", () => {
    view.characterTapped();
  });
}

/**
 * The visitor's tap in AR, in its order: a select the travelling words
 * own (a finger on them, or just lifted: `travel-registry.ts`) is theirs
 * and goes nowhere else; then the story's character,
 * then a model's card, then a world part (`world-part.ts`: a reading
 * stand's page turns, a reading sign's text opens in the reading sheet);
 * a tap any of them takes closes the pin sheet, and one none takes is the
 * pin sheet's.
 */
export function routeVisitorTap(
  tap: SelectTargetRay | null,
  to: {
    words(tap: SelectTargetRay | null): boolean;
    character(tap: SelectTargetRay | null): boolean;
    model(tap: SelectTargetRay | null): boolean;
    part(tap: SelectTargetRay | null): boolean;
    readonly pinSheet: {
      close(): void;
      tapped(tap: SelectTargetRay | null): void;
    };
  },
): void {
  if (to.words(tap)) return;
  if (to.character(tap) || to.model(tap) || to.part(tap)) {
    to.pinSheet.close();
  } else to.pinSheet.tapped(tap);
}

/** The open tour's declared characters by id, built once per manifest
 *  (compared by identity); none while no tour is open. */
export function declaredCharactersOf(
  manifest: () => Pick<TourManifest, "characters"> | null | undefined,
): () => ReadonlyMap<string, TourCharacter> {
  let declared: {
    manifest: unknown;
    byId: Map<string, TourCharacter>;
  } | null = null;
  return () => {
    const now = manifest() ?? null;
    if (declared?.manifest !== now) {
      declared = {
        manifest: now,
        byId: new Map((now?.characters ?? []).map((c) => [c.id, c])),
      };
    }
    return declared.byId;
  };
}

/**
 * The walk's `?debug=1` lines: the radar's
 * draw time and the frame time, for a visitor's radar only - a creator
 * has no radar, and two lines reading "-" would only crowd the readout.
 */
export function walkDebugLines(
  mode: ViewerMode,
  radar: Pick<WalkRadarView, "drawStats"> | null,
  frames: Pick<RollingWindow, "summary">,
  nowMs: number,
): string[] {
  if (mode !== "visitor" || radar === null) return [];
  return walkRadarDebugLines(radar.drawStats(nowMs), frames.summary(nowMs));
}

/**
 * A render that waits for the calls in progress:
 * `request` inside `during` defers it to the end of the outermost call,
 * once; outside any call it renders at once. A story's `onChange` fires
 * from inside a guide call (a find starts the story), where the guide's
 * view is half made and its walk batch has not reached the store yet.
 * `after` runs its work behind that render, at once outside any call.
 */
export function createCallGuard(render: () => void): {
  during(call: () => void): void;
  request(): void;
  after(run: () => void): void;
} {
  let depth = 0;
  let pending = false;
  const waiting: (() => void)[] = [];
  return {
    during(call) {
      depth += 1;
      try {
        call();
      } finally {
        depth -= 1;
        if (depth === 0) {
          if (pending) {
            pending = false;
            render();
          }
          for (const run of waiting.splice(0)) run();
        }
      }
    },
    request() {
      if (depth > 0) pending = true;
      else render();
    },
    after(run) {
      if (depth > 0) waiting.push(run);
      else run();
    },
  };
}

/** The sheet's extras while it is hidden (read by nothing). */
const NO_SHEET = {
  sheet: "peek",
  quick: null,
  end: null,
  position: "pending",
  story: null,
} as const;
