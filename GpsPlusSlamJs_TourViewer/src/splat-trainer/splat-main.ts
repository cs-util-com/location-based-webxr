/**
 * Entry of the splat trainer page (`splat/old/index.html`): picks the trainer
 * from the address, builds the page's store with the real recording reader,
 * and mounts the page. The trainer is the real one on the graphics card,
 * in a worker, with a phone's settings on a phone; `?trainer=practice` runs
 * the scripted practice trainer.
 *
 * @see splat-main.ts.md
 */

import {
  downloadBlob,
  ZIP_FILE_TYPE,
} from "gps-plus-slam-app-framework/storage";
import { readBrowserDevice } from "gps-plus-slam-app-framework/utils/perf-device";
import { writeFileOrAbort } from "gps-plus-slam-app-framework/storage/write-file-or-abort";

import { guardRun } from "gps-plus-slam-app-framework/utils/run-guard";
import { pageStorage } from "../page-storage.js";
import { deviceFacts } from "../checks/device-facts.js";
import {
  type AdapterFacts,
  type BatteryFacts,
  batteryText,
  browserLine,
  graphicsLines,
  windowLine,
} from "./device-lines.js";
import { duringTraining } from "./during-training.js";
import {
  createPracticeTrainer,
  POOR_PRACTICE_SCRIPT,
  practicePictures,
} from "./fake-trainer.js";
import { createGpuTrainer } from "./gpu-trainer.js";
import { browserLookTools, lookKeeper } from "./kept-look.js";
import {
  type ReadProgress,
  readRecordingPhotos,
  readSplatInputs,
} from "./recording-reader.js";
import { createRunLog, type RunLog } from "./run-log.js";
import { createRunRecorder, settingsText } from "./run-recorder.js";
import type { GpuLike } from "./trainer-adapter.js";
import { runProfile, trainerChoiceFrom } from "./trainer-choice.js";
import { isHandheld } from "./trainer-device.js";
import { stepGainOf } from "./sharper-settings.js";
import { trainerWorkerSpawner } from "./trainer-worker-spawn.js";
import { mountSplatTrainerPage } from "./trainer-page.js";
import { createTrainerPageStore } from "./trainer-page-store.js";
import { offerWalk, pageName, viewerLinks } from "../splat-viewer/hand-over.js";
import { partsToLookAt } from "./save-package.js";
import { walkedLine } from "./walked-line.js";
import { windowPlanner } from "./window-plan.js";

/** `userAgentData` is missing from TypeScript's DOM types and from the
 *  browsers that do not offer it. */
type MobileHintNavigator = Navigator & {
  readonly userAgentData?: { readonly mobile?: boolean };
};

/** What the log's lines read of `navigator` beyond the DOM's types. */
type LoggedNavigator = Navigator & {
  readonly gpu?: { requestAdapter(o: object): Promise<AdapterFacts | null> };
  readonly getBattery?: () => Promise<BatteryFacts>;
};

/** Puts what the browser says of itself and the graphics card in the log. */
function logDevice(log: RunLog): void {
  void deviceFacts().then((f) => log.fact(browserLine(f)));
  const gl = document.createElement("canvas").getContext("webgl");
  const device = readBrowserDevice(null, gl);
  // The name is all it was made for: a phone keeps few contexts.
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  log.fact(windowLine(device, { width: innerWidth, height: innerHeight }));
  const asked = (navigator as LoggedNavigator).gpu?.requestAdapter({
    powerPreference: "high-performance",
  });
  void Promise.resolve(asked)
    .catch(() => null)
    .then((adapter) => {
      for (const line of graphicsLines(adapter ?? null, device.gpuRenderer))
        log.fact(line);
    });
}

const root = document.getElementById("splat-root");
if (root !== null) {
  const choice = trainerChoiceFrom(location.search);
  const paper = (): string =>
    getComputedStyle(root).getPropertyValue("--print-paper").trim() ||
    "#2c3142";
  const timer = {
    now: () => performance.now(),
    set: (fn: () => void, ms: number) => window.setTimeout(fn, ms),
    clear: (id: unknown) => window.clearTimeout(id as number),
  };
  const handheld = isHandheld({
    mobile: (navigator as MobileHintNavigator).userAgentData?.mobile,
    userAgent: navigator.userAgent,
    maxTouchPoints: navigator.maxTouchPoints,
    coarsePointer: window.matchMedia("(pointer: coarse)").matches,
  });
  const profile = runProfile(choice, handheld);
  const { settings } = profile;
  const linesUp = choice.exactPositions === true;
  const gpu = (navigator as Navigator & { gpu?: GpuLike }).gpu;
  const adapter =
    choice.trainer === "practice"
      ? createPracticeTrainer({
          timer,
          pace: choice.pace,
          gpu: choice.gpu,
          lostStretch: choice.lost,
          memoryStretch: choice.memory,
          sharperMemoryStretch: choice.sharperMemory,
          linesUp,
          ...(choice.poor ? { script: POOR_PRACTICE_SCRIPT } : {}),
          picture: practicePictures(document, paper),
        })
      : createGpuTrainer({
          gpu,
          readPhotos: readRecordingPhotos,
          spawn: trainerWorkerSpawner(),
          timer,
          settings,
          // Its code and the calculation's are fetched when first needed.
          ...(linesUp
            ? {
                lineUp: () =>
                  import("./photo-poses-spawn.js").then((m) =>
                    m.lineUpPhotos(handheld),
                  ),
              }
            : {}),
        });
  const log = createRunLog({
    storage: pageStorage(),
    now: () => performance.now(),
  });
  const wakeLock = "wakeLock" in navigator ? navigator.wakeLock : undefined;
  const recorder = createRunRecorder({
    date: () => new Date(),
    search: location.search,
    log,
    now: () => performance.now(),
    settings,
    battery: () => {
      const nav = navigator as LoggedNavigator;
      return batteryText(nav.getBattery?.bind(nav));
    },
    guard: (hooks) => guardRun({ doc: document, wakeLock, ...hooks }),
    hasWakeLock: wakeLock !== undefined,
  });
  const first = settings.first;
  const read = (file: Blob, onProgress: ReadProgress) =>
    readSplatInputs(file, { onProgress });
  const plan = windowPlanner(first);
  // The practice trainer trains nothing: it keeps no log and no screen on.
  const real = choice.trainer !== "practice";
  const controller = createTrainerPageStore({
    adapter: real ? recorder.trainer(adapter) : adapter,
    handheld,
    linesUp,
    read: real ? recorder.reader(read) : read,
    plan: real ? recorder.planner(plan) : plan,
    stepGain: (stretch) => stepGainOf(stretch, settings),
    line: (captures) => walkedLine(captures, first.jumpSpeedMPerS),
    write: (handle, blob) => writeFileOrAbort(handle, blob),
    download: (blob, name) => downloadBlob(blob, name, ZIP_FILE_TYPE),
    keepLook: lookKeeper(browserLookTools),
    ...(real
      ? { onSave: (note) => recorder.saving(note), logText: () => log.text() }
      : {}),
  });
  // The finished stretches are shown by the viewer page in a tab of its own.
  const from = pageName();
  const viewer = viewerLinks(from);
  const stopOffering = offerWalk(from, (stretch, version) =>
    partsToLookAt(
      controller.store.getState(),
      controller.sides,
      stretch,
      version,
    ),
  );
  const page = mountSplatTrainerPage(root, controller, {
    win: window,
    handheld,
    decode: (blob) => createImageBitmap(blob),
    ...(real
      ? {
          log,
          // No link where the viewer could not get the walk.
          ...(viewer === undefined ? {} : { viewer }),
        }
      : {}),
  });
  void controller.probe();
  if (real) {
    log.fact(settingsText(profile.name, settings));
    if (linesUp)
      log.fact("positions: corrected before a sharper version trains");
    logDevice(log);
  }
  // A computer that goes to sleep stops the training as a dark phone does.
  const stopRecording = real
    ? duringTraining(controller.store, () => recorder.training())
    : () => {};
  // A page kept in the back/forward cache comes back alive (pageshow
  // with persisted): only a page that is really going away is torn down.
  window.addEventListener("pagehide", (event) => {
    if (event.persisted) return;
    stopRecording();
    stopOffering();
    page.dispose();
    controller.dispose();
  });
}
