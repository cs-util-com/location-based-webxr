/**
 * The part of the live page that makes a splat: the settings, the trainer's
 * worker, the photos' positions, the stored run and the files it hands over.
 * The page fetches it only once a recording is chosen, or where an earlier
 * visit left a run.
 *
 * @see live-making.ts.md
 */

import { reportWorkerErrors } from "gps-plus-slam-app-framework/utils/app-monitor";
import {
  downloadBlob,
  ZIP_FILE_TYPE,
} from "gps-plus-slam-app-framework/storage";
import { indexedDbKeyValueStore } from "gps-plus-slam-app-framework/storage/key-value-db";
import { getBuildInfo } from "gps-plus-slam-app-framework/utils/build-info";

import { pageStorage } from "../page-storage.js";
import type { KeptNavigator } from "../splat-trainer/kept-lock.js";
import { createKeptPositions } from "../splat-trainer/kept-positions.js";
import { createPiecePositions } from "../splat-trainer/piece-positions.js";
import {
  readRecordingPhotos,
  readRecordingPositions,
  readSplatInputs,
} from "../splat-trainer/recording-reader.js";
import type { RunLog } from "../splat-trainer/run-log.js";
import {
  packageFileName,
  splatFileName,
} from "../splat-trainer/save-package.js";
import type { GpuProbe } from "../splat-trainer/trainer-adapter.js";
import {
  phoneValuesFrom,
  runProfile,
} from "../splat-trainer/trainer-choice.js";
import { walkedLine } from "../splat-trainer/walked-line.js";
import { windowPlanner } from "../splat-trainer/window-plan.js";
import { toEditorFrame } from "../splat-view/editor-frame.js";
import type { SplatFileKind } from "../splat-view/splat-package-format.js";
import type { ViewerState } from "../splat-viewer/viewer-slice.js";
import {
  createStage,
  type StageColours,
} from "../splat-viewer/viewer-stage.js";
import { inMemory } from "./file-in-memory.js";
import type { SplatFiles } from "./live-files.js";
import type { LivePage } from "./live-page.js";
import { createLiveRun, type LiveRun, type LiveWorker } from "./live-run.js";
import { type FileSizes, liveActions, type LiveState } from "./live-slice.js";
import { exactPositions, liveSwitches, switchesText } from "./live-switches.js";
import {
  createLiveView,
  type LiveView,
  type LiveViewDeps,
} from "./live-view.js";
import { createRunKeeper } from "./run-keeper.js";
import { plannedSteps } from "./run-plan.js";
import { joinedOf, spzOf } from "./spz-spawn.js";
import { paceStore } from "./walk-time.js";

/** The most real pixels per CSS pixel: a saved splat's, less on a phone,
 *  where the trainer needs the card too. */
const PIXEL_RATIO = { phone: 1.25, computer: 2 } as const;
/** The most bytes that several splats may have together to be exported as one:
 *  joining and packing hold about three copies. */
const JOIN_MOST = { phone: 256e6, computer: 768e6 } as const;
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

export interface LiveMakingDeps {
  readonly nav: KeptNavigator;
  /** The page's address, for the switches in it. */
  readonly search: string;
  readonly handheld: boolean;
  readonly store: {
    getState(): { readonly live: LiveState; readonly viewer: ViewerState };
    dispatch: LiveViewDeps["store"]["dispatch"] &
      ((
        action: ReturnType<(typeof liveActions)[keyof typeof liveActions]>,
      ) => unknown);
    subscribe(listener: () => void): () => void;
  };
  readonly page: Pick<LivePage, "view" | "glide">;
  readonly log: RunLog;
  readonly probe: () => Promise<GpuProbe>;
  readonly colours: () => StageColours;
  readonly calm: () => boolean;
  /** The splat of this scan is whole in a file (`live-scan.ts`). */
  readonly scanDone: (scan: string) => Promise<void>;
}

export interface LiveMaking {
  readonly run: LiveRun;
  repaint(): void;
  /** Back to where the first photo was taken. */
  home(): void;
  /** The three of the page's own (`live-page.ts`). */
  save(): Promise<boolean>;
  exportFiles(): Promise<FileSizes>;
  exportAs(kind: SplatFileKind): Promise<boolean>;
}

/** Looks for a run of an earlier visit at once. */
export function startMaking(deps: LiveMakingDeps): LiveMaking {
  const { nav, search, handheld, store, page, log } = deps;
  const live = {
    getState: () => store.getState().live,
    dispatch: store.dispatch,
  };
  const asked = phoneValuesFrom(search);
  const switches = liveSwitches(search);
  const profile = runProfile(asked, handheld);
  const steps = plannedSteps(search, asked?.steps);
  const settings = {
    ...profile.settings,
    ...{ minIterations: steps, maxIterations: steps },
  };
  const exact = exactPositions(search);
  const built = PIXEL_RATIO[handheld ? "phone" : "computer"];
  log.fact(`settings of a ${profile.name}`);
  log.fact(switchesText(switches, exact));
  log.fact(
    `limits: ${String(steps)} steps planned, ${String(settings.maxSplats ?? "the library's")} splats, ${String(settings.targetMemoryBytes / 1e6)} MB of photos, ${String(settings.maxFrames)} photos, ${String(settings.windowM)} m`,
  );

  /** The files the export's choice shows the sizes of. */
  let offered: SplatFiles | null = null;
  let view: LiveView | null = null;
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
      reportWorkerErrors(
        new Worker(new URL("./live-trainer.worker.ts", import.meta.url), {
          type: "module",
        }),
      ) as unknown as LiveWorker,
    ...{ probe: deps.probe, scanDone: deps.scanDone },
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
      view = createLiveView({
        ...hooks,
        ...{ host: page.view, glide: page.glide },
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
        ...{ colours: deps.colours, calm: deps.calm },
        onLost: () => run.pictureLost(),
      });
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

  return {
    run,
    repaint: () => view?.repaint(),
    home: () => view?.home(),
    save: async () => {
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
    exportFiles: async () => {
      const files = await run.files();
      if (files === null) throw new Error("nothing to export");
      offered = files;
      const { ply, spz, zipped } = files;
      return { spz: spz?.size ?? null, ply: ply.size, zipped };
    },
    exportAs: async (kind) => {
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
  };
}
