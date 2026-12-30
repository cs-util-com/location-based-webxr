/**
 * Entry of the live splat page (`splat/index.html`): gives the run its
 * address, device, worker, picture and log, and keeps the screen on while it
 * trains.
 *
 * @see live-main.ts.md
 */

import { combineReducers, configureStore } from "@reduxjs/toolkit";
import {
  downloadBlob,
  ZIP_FILE_TYPE,
} from "gps-plus-slam-app-framework/storage";
import { indexedDbKeyValueStore } from "gps-plus-slam-app-framework/storage/key-value-db";
import { getBuildInfo } from "gps-plus-slam-app-framework/utils/build-info";
import { copyWithFeedback } from "gps-plus-slam-app-framework/utils/copy-with-feedback";
import { readBrowserDevice } from "gps-plus-slam-app-framework/utils/perf-device";

import { deviceFacts } from "../checks/device-facts.js";
import { pageStorage } from "../page-storage.js";
import { guardRun } from "gps-plus-slam-app-framework/utils/run-guard";
import {
  type AdapterFacts,
  browserLine,
  graphicsLines,
  windowLine,
} from "../splat-trainer/device-lines.js";
import { createKeptPositions } from "../splat-trainer/kept-positions.js";
import { createPiecePositions } from "../splat-trainer/piece-positions.js";
import {
  readRecordingPhotos,
  readRecordingPositions,
  readSplatInputs,
} from "../splat-trainer/recording-reader.js";
import { createRunLog } from "../splat-trainer/run-log.js";
import {
  packageFileName,
  splatFileName,
} from "../splat-trainer/save-package.js";
import { type GpuLike, probeWebGpu } from "../splat-trainer/trainer-adapter.js";
import {
  runProfile,
  trainerChoiceFrom,
} from "../splat-trainer/trainer-choice.js";
import { isHandheld } from "../splat-trainer/trainer-device.js";
import { walkedLine } from "../splat-trainer/walked-line.js";
import { windowPlanner } from "../splat-trainer/window-plan.js";
import {
  initialViewerState,
  viewerReducer,
} from "../splat-viewer/viewer-slice.js";
import { attachFileDrop } from "../splat-viewer/file-drop.js";
import { viewerOptions } from "../splat-viewer/viewer-options.js";
import { createStage, hasWebGl2 } from "../splat-viewer/viewer-stage.js";
import { toEditorFrame } from "../splat-view/editor-frame.js";
import type { RequestAr } from "./ar-course.js";
import { createLiveOpening } from "./live-opening.js";
import { mountLivePage } from "./live-page.js";
import { inMemory } from "./file-in-memory.js";
import type { SplatFiles } from "./live-files.js";
import { createLiveRun, type LiveWorker } from "./live-run.js";
import { liveActions, liveReducer } from "./live-slice.js";
import { plannedSteps } from "./run-plan.js";
import { exactPositions, liveSwitches, switchesText } from "./live-switches.js";
import { createLiveView } from "./live-view.js";
import { createRunKeeper } from "./run-keeper.js";
import { keepScreenOn } from "./screen-on.js";
import { joinedOf, spzOf } from "./spz-spawn.js";
import { paceStore } from "./walk-time.js";

/** The most real pixels per CSS pixel: the viewer page's, less on a phone,
 *  where the trainer needs the card too. */
const PIXEL_RATIO = { phone: 1.25, computer: 2 } as const;
/** The same for a saved splat, with the card to itself. */
const SAVED_PIXEL_RATIO = { phone: 1.5, computer: 2 } as const;
/** The most bytes that several splats may have together to be exported as one:
 *  joining and packing hold about three copies. */
const JOIN_MOST = { phone: 256e6, computer: 768e6 } as const;
const LOG_KEY = "splat-live.run-log";
const POSITIONS_DB = "splat-photo-positions";

/** The browser's database, or undefined where reading it throws (storage
 *  forbidden). */
function browserDatabase(): IDBFactory | undefined {
  try {
    return window.indexedDB;
  } catch {
    return undefined;
  }
}

type LiveNavigator = Navigator & {
  readonly gpu?: GpuLike & {
    requestAdapter(o: object): Promise<AdapterFacts | null>;
  };
  readonly userAgentData?: { readonly mobile?: boolean };
};

const root = document.getElementById("viewer-root");
if (root !== null) {
  const nav = navigator as LiveNavigator;
  const { search } = location;
  const choice = trainerChoiceFrom(search);
  const switches = liveSwitches(search);
  const handheld = isHandheld({
    mobile: nav.userAgentData?.mobile,
    userAgent: nav.userAgent,
    maxTouchPoints: nav.maxTouchPoints,
    coarsePointer: window.matchMedia("(pointer: coarse)").matches,
  });
  const profile = runProfile(choice, handheld);
  const steps = plannedSteps(search, choice.phone?.steps);
  const settings = {
    ...profile.settings.first,
    ...{ minIterations: steps, maxIterations: steps },
  };
  const exact = exactPositions(search);

  const store = configureStore({
    reducer: combineReducers({ live: liveReducer, viewer: viewerReducer }),
    preloadedState: { viewer: initialViewerState(1) },
  });
  const live = {
    getState: () => store.getState().live,
    dispatch: store.dispatch,
    subscribe: (heard: () => void) => store.subscribe(heard),
  };

  let requestAr: RequestAr | undefined;
  if (switches.besideAr) {
    store.dispatch(liveActions.arChecking());
    void import("./ar-session.js")
      .then((api) => {
        requestAr = api.requestAr(page.overlay);
        return api.isWebXRSupported();
      })
      .then(
        (supported) => store.dispatch(liveActions.arSupported(supported)),
        () => store.dispatch(liveActions.arSupported(false)),
      );
  }

  const log = createRunLog({
    key: LOG_KEY,
    storage: pageStorage(),
    now: () => performance.now(),
  });
  const built = PIXEL_RATIO[handheld ? "phone" : "computer"];
  log.fact(
    `splat page, ${new Date().toISOString()}, settings of a ${profile.name}`,
  );
  log.fact(switchesText(switches, exact));
  log.fact(
    `limits: ${String(steps)} steps planned, ${String(settings.maxSplats ?? "the library's")} splats, ${String(settings.targetMemoryBytes / 1e6)} MB of photos, ${String(settings.maxFrames)} photos, ${String(settings.windowM)} m`,
  );
  log.fact(
    windowLine(readBrowserDevice(null, null), {
      width: innerWidth,
      height: innerHeight,
    }),
  );
  void deviceFacts().then((facts) => log.fact(browserLine(facts)));
  void Promise.resolve(
    nav.gpu?.requestAdapter({ powerPreference: "high-performance" }),
  )
    .catch(() => null)
    .then((adapter) => {
      for (const line of graphicsLines(adapter ?? null, null)) log.fact(line);
    });

  const probed = probeWebGpu(nav.gpu);
  void probed.then((found) => store.dispatch(liveActions.probed(found.kind)));

  /** The files the export's choice shows the sizes of. */
  let offered: SplatFiles | null = null;
  const css = (key: string): string =>
    getComputedStyle(root).getPropertyValue(key).trim() || "#888888";
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  let repaint = (): void => {};
  let goHome = (): void => {};

  const page = mountLivePage(root, {
    store: live,
    viewer: () => store.getState().viewer,
    onFile: (file) => void opening.choose(file),
    onTrouble: (does) => {
      if (does === "reload") location.reload();
      else opening.again();
    },
    onChoose: (pieces) => run.choose(pieces),
    onGoOn: () => void run.resume(),
    onPause: () => run.pause(),
    onContinue: () => run.goOn(),
    onEnough: () => run.goodEnough(),
    onAr: () => {
      if (requestAr) void run.startAr(requestAr);
    },
    onHome: () => {
      if (!opening.leave()) goHome();
    },
    onSave: async () => {
      const zip = await run.pack();
      if (zip === null) throw new Error("nothing to save");
      let failed = false;
      const done = await downloadBlob(
        zip,
        packageFileName(run.name()),
        ZIP_FILE_TYPE,
        () => {
          failed = true;
        },
      );
      if (done) {
        log.line(`saved ${(zip.size / 1e6).toFixed(1)} MB`);
        // Then it went to the downloads, where it can fail unseen: what is
        // stored stays.
        if (failed) log.line("the chosen file could not be written");
        else run.saved();
      }
      return done;
    },
    onExportFiles: async () => {
      const files = await run.files();
      if (files === null) throw new Error("nothing to export");
      offered = files;
      const { ply, spz, zipped } = files;
      return { spz: spz?.size ?? null, ply: ply.size, zipped };
    },
    onExport: async (kind) => {
      const file = offered?.[kind];
      if (!file) throw new Error(`no ${kind} to export`);
      const name = splatFileName(run.name(), kind);
      const done = await (offered?.zipped === true
        ? downloadBlob(file, `${name}.zip`, ZIP_FILE_TYPE)
        : downloadBlob(file, name, {
            description: "Gaussian splat",
            mimeType: "application/octet-stream",
            extension: `.${kind}`,
          }));
      if (done)
        log.line(`exported a ${kind} of ${(file.size / 1e6).toFixed(1)} MB`);
      return done;
    },
    onCopyLog: (button) => {
      const clipboard = nav.clipboard as Clipboard | undefined;
      void copyWithFeedback(
        button,
        log.copyText() ?? log.text(),
        clipboard === undefined ? undefined : (t) => clipboard.writeText(t),
        { busy: "Copying", done: "Log copied", failed: "Could not copy" },
      ).then(() =>
        window.setTimeout(() => (button.textContent = "Copy log"), 2500),
      );
    },
  });

  const run = createLiveRun({
    ...{ store: live, settings, switches, log },
    keeper: createRunKeeper({
      nav,
      now: () => performance.now(),
      log: (line) => log.line(line),
      logText: () => log.text(),
      onKept: (kept) => store.dispatch(liveActions.keptChanged(kept)),
    }),
    spawn: () =>
      new Worker(new URL("./live-trainer.worker.ts", import.meta.url), {
        type: "module",
      }) as unknown as LiveWorker,
    probe: () => probed,
    read: (file, onProgress) => readSplatInputs(file, { onProgress }),
    takeIn: (file) => inMemory(file),
    readPhotos: readRecordingPhotos,
    plan: windowPlanner(settings),
    line: (captures) => walkedLine(captures, settings.jumpSpeedMPerS),
    decode: (photo) => createImageBitmap(photo),
    toSpz: spzOf,
    join: joinedOf,
    joinMost: JOIN_MOST[handheld ? "phone" : "computer"],
    pace: paceStore(pageStorage()),
    forEditor: async (ply) =>
      new Blob([toEditorFrame(await ply.arrayBuffer())]),
    makeView: (hooks) => {
      const view = createLiveView({
        ...hooks,
        ...{ host: page.view, stick: page.stick, glide: page.glide },
        win: window,
        store: {
          getState: () => store.getState().viewer,
          dispatch: store.dispatch,
          subscribe: (heard) => store.subscribe(heard),
        },
        makeStage: (stageHooks) =>
          createStage(page.view, {
            ...stageHooks,
            pixelRatio: Math.min(devicePixelRatio, built),
          }),
        colours: () => ({
          skyHigh: css("--sky-high"),
          skyLow: css("--sky-low"),
          skyGround: css("--sky-ground"),
          accent: css("--accent"),
        }),
        calm: () => reduced.matches,
        onLost: () => run.pictureLost(),
      });
      repaint = () => view.repaint();
      goHome = () => view.home();
      return view;
    },
    ...(exact
      ? {
          place: createPiecePositions({
            inRecording: readRecordingPositions,
            kept: createKeptPositions(
              indexedDbKeyValueStore(
                browserDatabase(),
                POSITIONS_DB,
                "positions",
              ),
            ),
            // The calculation's code is fetched only when it is needed.
            lineUp: () =>
              import("../splat-trainer/photo-poses-spawn.js").then((m) =>
                m.lineUpPhotos(handheld),
              ),
            library: () => getBuildInfo().libraryVersion,
            now: () => performance.now(),
          }),
        }
      : {}),
    now: () => performance.now(),
  });

  const touch = window.matchMedia("(pointer: coarse)").matches;
  const opening = createLiveOpening({
    ...{ win: window, root, store, page, log, run, touch },
    keep: viewerOptions(search, touch).keep,
    probe: () => probed,
    canDraw: () => hasWebGl2(document),
    calm: () => reduced.matches,
    makeStage: (hooks) =>
      createStage(page.view, {
        ...hooks,
        pixelRatio: Math.min(
          devicePixelRatio,
          SAVED_PIXEL_RATIO[touch ? "phone" : "computer"],
        ),
      }),
  });
  const drops = new AbortController();
  attachFileDrop({
    ...{ win: window, over: page.over, signal: drops.signal },
    file: (file) => void opening.choose(file),
  });

  const letScreenGo = keepScreenOn({
    store: live,
    log: (line) => log.line(line),
    guard: (note) =>
      guardRun({
        doc: document,
        wakeLock: "wakeLock" in navigator ? navigator.wakeLock : undefined,
        log: (line) => log.line(line),
        note: (what) => {
          note(what);
          if (what === "hidden") run.hidden();
        },
      }),
  });
  if (!("wakeLock" in navigator))
    log.fact("this browser cannot keep the screen on");

  const onResize = (): void => repaint();
  window.addEventListener("resize", onResize);
  window
    .matchMedia("(prefers-color-scheme: light)")
    .addEventListener("change", onResize);
  // A page kept in the back/forward cache comes back alive: only one that is
  // really going away is torn down.
  window.addEventListener("pagehide", (event) => {
    if (event.persisted) return;
    letScreenGo();
    drops.abort();
    opening.dispose();
    run.dispose();
    page.dispose();
  });
}
