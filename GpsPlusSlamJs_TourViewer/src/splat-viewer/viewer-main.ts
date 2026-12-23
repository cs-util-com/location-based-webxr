/**
 * Entry of the splat viewer page (`splat/view/index.html`): gives the page
 * its address, the device, the log and the real picture.
 *
 * @see viewer-main.ts.md
 */

import { readBrowserDevice } from "gps-plus-slam-app-framework/utils/perf-device";

import { deviceFacts } from "../checks/device-facts.js";
import { browserLine, windowLine } from "../splat-trainer/device-lines.js";
import { createRunLog } from "../splat-trainer/run-log.js";
import { VIEWER_LOG_KEY } from "./viewer-log.js";
import { viewerOptions } from "./viewer-options.js";
import { mountSplatViewer } from "./viewer-page.js";
import { createStage, hasWebGl2 } from "./viewer-stage.js";

/** The most real pixels per CSS pixel: a phone's own 3 would be nine times
 *  the work of 1, and a splat has no fine edge that would show it. */
const PIXEL_RATIO = { phone: 1.5, computer: 2 } as const;

/** `localStorage`, or null where reading it throws (storage forbidden). */
function pageStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const root = document.getElementById("viewer-root");
if (root !== null) {
  const touch = window.matchMedia("(pointer: coarse)").matches;
  const log = createRunLog({
    key: VIEWER_LOG_KEY,
    storage: pageStorage(),
    now: () => performance.now(),
  });
  log.fact(
    windowLine(readBrowserDevice(null, null), {
      width: innerWidth,
      height: innerHeight,
    }),
  );
  void deviceFacts().then((facts) => log.fact(browserLine(facts)));
  const most = PIXEL_RATIO[touch ? "phone" : "computer"];
  const viewer = mountSplatViewer(root, {
    win: window,
    options: viewerOptions(location.search, touch),
    log,
    touch,
    canDraw: () => hasWebGl2(document),
    makeStage: (host, hooks) =>
      createStage(host, {
        ...hooks,
        pixelRatio: Math.min(devicePixelRatio, most),
      }),
  });
  // A page kept in the back/forward cache comes back alive (pageshow with
  // persisted): only one that is really going away is torn down.
  window.addEventListener("pagehide", (event) => {
    if (!event.persisted) viewer.dispose();
  });
}
