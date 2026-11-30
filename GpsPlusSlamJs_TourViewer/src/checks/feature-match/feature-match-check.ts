/**
 * The feature matching benchmark page's entry: the store, the log, the
 * camera, the measuring block (`bench-engine.ts`) and the view. It is a
 * view on the page's store (`feature-match-store.ts`): taps dispatch
 * actions, each part's `render` draws the state.
 *
 * @see feature-match-check.ts.md
 */
import { startBenchEngine } from "./bench-engine";
import { sessionToken } from "./bench-export";
import { previewFrame } from "./bench-image";
import { errorText } from "./bench-net";
import { createCameraControl } from "./camera-control";
import { sameDrawing } from "./cockpit-model";
import { cockpitVideo, startCockpitView } from "./cockpit-view";
import { featureMatchActions as A } from "./feature-match-slice";
import { guidedVideo, startGuidedView } from "./guided-view";
import { indexedDbKeyValueStore } from "../../key-value-db";
import {
  createFeatureMatchStore,
  holdTabLock,
  PHOTO_DB,
  PHOTO_STORE,
  type KeyValueStorage,
} from "./feature-match-store";
import { createMeasureClient, type MeasureWorker } from "./measure-client";
import { startMeasureQueue } from "./measure-queue";
import { pngFrame } from "./png-frame";
import { guardRun } from "./run-guard";

/** `localStorage` behind calls, so a blocked storage throws inside them. */
const pageStorage: KeyValueStorage = {
  getItem: (key) => localStorage.getItem(key),
  setItem: (key, value) => {
    localStorage.setItem(key, value);
  },
};

/** Starts the page on `root` (the document in the HTML entry). */
export function startFeatureMatchCheck(root: ParentNode = document): void {
  const fm = createFeatureMatchStore({
    storage: pageStorage,
    // This page load's token for the frames JSON (no time, no place).
    session: sessionToken(crypto.getRandomValues(new Uint8Array(4))),
    // The session's creation time: a fresh run starts at it and its zip
    // is named by it (local time, `runZipName`).
    startedAt: Date.now(),
    revokeUrl: (url) => URL.revokeObjectURL(url),
    photoDb: indexedDbKeyValueStore(
      typeof indexedDB === "undefined" ? undefined : indexedDB,
      PHOTO_DB,
      PHOTO_STORE,
    ),
    // Called only after a database call settled, long after `fail` exists.
    photoDbFailed: (e) => {
      fail("photo storage", e);
    },
    previewOf: async (png) => previewFrame(await pngFrame(png)),
    lock: () => holdTabLock(navigator.locks),
  });
  const { store } = fm;

  /** A log line with the page time in front. */
  const stamp = (line: string): string =>
    `[${(performance.now() / 1000).toFixed(1)}s] ${line}`;
  const log = (line: string): void => {
    store.dispatch(A.logged(stamp(line)));
  };
  const fail = (where: string, e: unknown): void => {
    const line = `${where}: ${errorText(e)}`;
    store.dispatch(A.failed({ line, stamped: stamp(`ERROR ${line}`) }));
  };
  window.addEventListener("error", (ev) =>
    fail("page", ev.error ?? ev.message),
  );
  window.addEventListener("unhandledrejection", (ev) =>
    fail("page", ev.reason),
  );

  try {
    performance.setResourceTimingBufferSize(1000);
  } catch {
    // Older browsers keep their default buffer; sizes may then read "-".
  }

  // The camera stays out of the state: it is a browser resource. It must
  // not run beside the timed runs (it costs the CPU and GPU measured).
  // The view is picked in the page head from `?ui` (guided by default).
  const guided = document.documentElement.dataset.ui !== "cockpit";
  const camera = createCameraControl(
    guided ? guidedVideo(root) : cockpitVideo(root),
    {
      getUserMedia: (c) => navigator.mediaDevices.getUserMedia(c),
      log,
      fail,
      changed: (on) => store.dispatch(A.cameraChanged(on)),
    },
  );
  const engine = startBenchEngine({
    root,
    fm,
    log,
    fail,
    stamp,
    stopCamera: camera.stop,
  });
  const viewDeps = { root, fm, engine, camera, log, fail };
  const view = guided ? startGuidedView(viewDeps) : startCockpitView(viewDeps);

  // The ready pairs are measured in a worker while the tester shoots;
  // the worker, its Blobs and the wake lock are resources, the queue's
  // status is the store's.
  const client = createMeasureClient(
    () =>
      new Worker(
        new URL("./feature-match-measure.worker.ts", import.meta.url),
        { type: "module" },
      ) as unknown as MeasureWorker,
  );
  const stopQueue = startMeasureQueue({
    store,
    readPhoto: fm.readPhoto,
    client,
    putMatches: (key, json, action) => {
      fm.put(fm.sides.results, [[key, json]], action);
    },
    guard: () =>
      guardRun({
        doc: document,
        wakeLock: "wakeLock" in navigator ? navigator.wakeLock : undefined,
        log,
      }),
    log,
  });
  window.addEventListener("pagehide", (ev) => {
    // A page kept in the back-forward cache comes back with its worker.
    if (!ev.persisted) {
      stopQueue();
      client.close();
    }
  });

  window.addEventListener("pagehide", camera.stop);
  // The log is written a second after a line; a closing page writes it now.
  window.addEventListener("pagehide", fm.flushLog);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      fm.flushLog();
    }
  });
  // A motion reading writes the store up to 60 times a second; the page
  // draws only when what it shows changed (`sameDrawing`).
  let drawn = store.getState();
  store.subscribe(() => {
    const s = store.getState();
    if (sameDrawing(drawn, s)) {
      return;
    }
    drawn = s;
    engine.render();
    view();
  });
  engine.render();
  view();
  void fm.restore().then(
    () => {
      if (store.getState().otherTab) {
        log("another tab holds this test: this one takes no photo");
      }
    },
    (e: unknown) => {
      fail("photo storage", e);
    },
  );
  if (fm.oldPlanDiscarded) {
    log("stored plan of version 1 discarded (no migration)");
  }
  log("ready");
}
