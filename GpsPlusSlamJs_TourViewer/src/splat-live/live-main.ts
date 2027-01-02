/**
 * Entry of the live splat page (`splat/index.html`): gives the page its
 * address, device, picture and log, fetches what makes splats once that is
 * needed, and keeps the screen on while it trains.
 *
 * @see live-main.ts.md
 */

import "./monitor-start.js";
import { combineReducers, configureStore } from "@reduxjs/toolkit";
import {
  shareOrDownloadBlob,
  ZIP_FILE_TYPE,
} from "gps-plus-slam-app-framework/storage";
import { scanFileHandles } from "gps-plus-slam-app-framework/storage/scan-file-handles";
import { askedScan } from "gps-plus-slam-app-framework/storage/scan-handover";
import { copyWithFeedback } from "gps-plus-slam-app-framework/utils/copy-with-feedback";
import { readBrowserDevice } from "gps-plus-slam-app-framework/utils/perf-device";

import { deviceFacts } from "../checks/device-facts.js";
import { pageStorage } from "../page-storage.js";
import { probeImmersiveArSupport } from "gps-plus-slam-app-framework/sensors/webxr-support-probe";
import { guardSlidersIn } from "gps-plus-slam-app-framework/utils/slider-scroll-guard";
import { guardRun } from "gps-plus-slam-app-framework/utils/run-guard";
import {
  type AdapterFacts,
  browserLine,
  graphicsLines,
  windowLine,
} from "../splat-trainer/device-lines.js";
import { createRunLog } from "../splat-trainer/run-log.js";
import { type GpuLike, probeWebGpu } from "../splat-trainer/trainer-adapter.js";
import { isHandheld } from "../splat-trainer/trainer-device.js";
import {
  initialViewerState,
  viewerActions,
  viewerReducer,
} from "../splat-viewer/viewer-slice.js";
import { attachFileDrop } from "../splat-viewer/file-drop.js";
import { keptStretches } from "../splat-viewer/viewer-options.js";
import {
  createStage,
  hasWebGl2,
  type StageColours,
} from "../splat-viewer/viewer-stage.js";
import type { RequestAr } from "./ar-course.js";
import { createLiveOpening } from "./live-opening.js";
import { mountLivePage } from "./live-page.js";
import type { LiveMaking } from "./live-making.js";
import { hasStoredRun } from "./stored-run.js";
import { createLiveScan } from "./live-scan.js";
import { liveActions, liveReducer } from "./live-slice.js";
import { liveSwitches } from "./live-switches.js";
import { scanReducer } from "./scan-slice.js";
import { keepScreenOn } from "./screen-on.js";

/** The most real pixels per CSS pixel for a saved splat, which has the graphics
 *  card to itself. */
const SAVED_PIXEL_RATIO = { phone: 1.5, computer: 2 } as const;
const LOG_KEY = "splat-live.run-log";

type LiveNavigator = Navigator & {
  readonly gpu?: GpuLike & {
    requestAdapter(o: object): Promise<AdapterFacts | null>;
  };
  readonly userAgentData?: { readonly mobile?: boolean };
};

// A swipe that only crosses the line of the walk must not move it.
guardSlidersIn(document);

const root = document.getElementById("viewer-root");
if (root !== null) {
  const nav = navigator as LiveNavigator;
  const { search } = location;
  const switches = liveSwitches(search);
  const handheld = isHandheld({
    mobile: nav.userAgentData?.mobile,
    userAgent: nav.userAgent,
    maxTouchPoints: nav.maxTouchPoints,
    coarsePointer: window.matchMedia("(pointer: coarse)").matches,
  });
  const store = configureStore({
    reducer: combineReducers({
      ...{ live: liveReducer, viewer: viewerReducer, scan: scanReducer },
    }),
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
  log.fact(`splat page, ${new Date().toISOString()}`);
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

  void probeImmersiveArSupport().then((scans) =>
    store.dispatch(liveActions.scanAsked(scans)),
  );

  const css = (key: string): string =>
    getComputedStyle(root).getPropertyValue(key).trim() || "#888888";
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const colours = (): StageColours => ({
    skyHigh: css("--sky-high"),
    skyLow: css("--sky-low"),
    skyGround: css("--sky-ground"),
  });

  /** What makes splats, once it is there. */
  let making: LiveMaking | null = null;
  let fetched: Promise<LiveMaking> | null = null;
  const make = (): Promise<LiveMaking> =>
    (fetched ??= import("./live-making.js").then(
      ({ startMaking }) =>
        (making = startMaking({
          ...{ nav, search, handheld, store, page, log, colours },
          ...{ probe: () => probed, calm: () => reduced.matches },
          scanDone: (id) => scan.splatSaved(id),
        })),
      (err: unknown) => {
        // The next one who asks may find the network back.
        fetched = null;
        throw err;
      },
    ));
  /** For a control that is there only while a run is. */
  const madeNow = (): LiveMaking => {
    if (making === null) throw new Error("there is no run");
    return making;
  };

  const page = mountLivePage(root, {
    store: live,
    viewer: () => store.getState().viewer,
    scan: () => store.getState().scan,
    onScan: (does) => void scan.use(does),
    clock: () => Date.now(),
    onFile: (file) => void opening.choose(file),
    onTrouble: (does) => {
      if (does === "reload") location.reload();
      else opening.again();
    },
    onPlay: () => opening.play(),
    onSlide: (atM) => opening.slideTo(atM),
    onChoose: (pieces) => making?.run.choose(pieces),
    onGoOn: () => void making?.run.resume(),
    onPause: () => making?.run.pause(),
    onContinue: () => making?.run.goOn(),
    onEnough: () => making?.run.goodEnough(),
    onSharpen: () => void making?.run.sharpen(),
    onSwitch: () => making?.run.switchSplat(),
    onLines: () => void store.dispatch(viewerActions.linesSwitched()),
    onAr: () => {
      if (requestAr) void making?.run.startAr(requestAr);
    },
    onHome: () => {
      if (!opening.leave()) making?.home();
    },
    onSave: () => madeNow().save(),
    onExportFiles: () => madeNow().exportFiles(),
    onExport: (kind) => madeNow().exportAs(kind),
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

  const touch = window.matchMedia("(pointer: coarse)").matches;
  const opening = createLiveOpening({
    ...{ win: window, root, store, page, log },
    keep: keptStretches(search, touch),
    probe: () => probed,
    run: () => making?.run ?? null,
    make: async () => (await make()).run,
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

  /** Whoever makes splats shows the run that is stored. */
  const findRun = async (): Promise<void> => {
    try {
      if (await hasStoredRun(nav)) await make();
      else store.dispatch(liveActions.earlierRun("none"));
    } catch {
      store.dispatch(liveActions.earlierRun("unreadable"));
    }
  };
  // Until it is known whether an earlier visit left a run, none may take its
  // place.
  store.dispatch(liveActions.earlierRun("looking"));
  void findRun();

  const scan = createLiveScan(askedScan(search), {
    ...{ nav, store, log, opening, now: () => performance.now() },
    files: scanFileHandles(),
    lookForRun: () => making?.run.lookAgain() ?? findRun(),
    runName: () => making?.run.name() ?? null,
    share: (file) => shareOrDownloadBlob(file, file.name, ZIP_FILE_TYPE),
    address: {
      search: () => location.search,
      replace: (to) =>
        history.replaceState(
          history.state,
          "",
          `${location.pathname}${to}${location.hash}`,
        ),
    },
  });
  // A scan or a run may have come or gone in another tab, and in the recorder
  // that this page was left for.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void scan.lookAgain();
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) void scan.lookAgain();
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
          if (what === "hidden") making?.run.hidden();
        },
      }),
  });
  if (!("wakeLock" in navigator))
    log.fact("this browser cannot keep the screen on");

  const onResize = (): void => making?.repaint();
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
    scan.dispose();
    opening.dispose();
    making?.run.dispose();
    page.dispose();
  });
}
