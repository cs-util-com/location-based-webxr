/**
 * The splat viewer page as a module: opens a file that is chosen or dropped,
 * or a walk the trainer page hands over, and shows it. It ties the parts
 * together: the store, what lies over the picture, the hands, the walk in
 * motion and the log.
 *
 * @see viewer-page.ts.md
 */

import "./viewer.css";

import { configureStore } from "@reduxjs/toolkit";
import { copyWithFeedback } from "gps-plus-slam-app-framework/utils/copy-with-feedback";

import type { RunLog } from "../splat-trainer/run-log.js";
import {
  openSplatParts,
  readSplatPackage,
} from "../splat-view/read-splat-package.js";
import { askForWalk } from "./hand-over.js";
import { attachFileDrop } from "./file-drop.js";
import { attachFreeHands } from "./free-hands.js";
import { attachHands } from "./viewer-hands.js";
import { mountHud } from "./viewer-hud.js";
import { createViewerLog } from "./viewer-log.js";
import type { ViewerOptions } from "./viewer-options.js";
import type { ShowDeps } from "./viewer-show.js";
import {
  initialViewerState,
  phaseOf,
  viewerActions as A,
  viewerReducer,
} from "./viewer-slice.js";
import { createWalkOpening } from "./walk-opening.js";

export interface ViewerEnvironment {
  readonly win: Window;
  readonly options: ViewerOptions;
  readonly log: RunLog;
  /** Whether the browser can draw at all. */
  readonly canDraw: () => boolean;
  /** Puts a stage into the picture's element. Throws where it cannot. */
  readonly makeStage: (
    host: HTMLElement,
    hooks: Parameters<ShowDeps["makeStage"]>[0],
  ) => ReturnType<ShowDeps["makeStage"]>;
  /** A finger is the first pointing device. */
  readonly touch: boolean;
}

export interface MountedViewer {
  dispose(): void;
}

export function mountSplatViewer(
  root: HTMLElement,
  env: ViewerEnvironment,
): MountedViewer {
  const { win, touch } = env;
  const store = configureStore({
    reducer: viewerReducer,
    preloadedState: initialViewerState(env.options.keep),
  });
  const { dispatch } = store;
  const log = createViewerLog(env.log);
  const reduced = win.matchMedia("(prefers-reduced-motion: reduce)");
  const calm = (): boolean => reduced.matches;
  const off = new AbortController();

  const hud = mountHud(root, {
    choose: () => hud.pick(),
    file: (file) => void openFile(file),
    troubleAction: (does) => {
      if (does === "reload") win.location.reload();
      else if (does === "again") walk.again();
      else hud.pick();
    },
    mainAction: () => dispatch(A.mainActionTaken()),
    free: () => freeHands.start(),
    way: (way) => freeHands.choose(way),
    card: (shown) => dispatch(A.cardShown(shown)),
    copyLog: (button) => void copyLog(button),
  });
  const hands = attachHands({
    ...{ view: hud.view, line: hud.line, track: hud.track, ring: hud.ring },
    ...{ win, store, calm },
    onChange: () => walk.show()?.wake(),
  });

  const freeHands = attachFreeHands({
    ...{ view: hud.view, stick: hud.stick, glide: hud.glide, win, store },
    shown: () => walk.show()?.shown() ?? null,
    onChange: () => walk.show()?.wake(),
  });
  const allHands: ShowDeps["hands"] = {
    tick: (dt) => {
      hands.tick(dt);
      freeHands.tick(dt);
    },
    busy: () => hands.busy() || freeHands.busy(),
    dragged: () => hands.dragged(),
  };

  /* ----- the log ----- */

  async function copyLog(button: HTMLButtonElement): Promise<void> {
    const clipboard = win.navigator.clipboard as Clipboard | undefined;
    await copyWithFeedback(
      button,
      env.log.copyText() ?? "",
      clipboard === undefined ? undefined : (t) => clipboard.writeText(t),
      { busy: "Copying", done: "Log copied", failed: "Could not copy" },
    );
    win.setTimeout(() => {
      button.textContent = "Copy log";
    }, 2500);
  }

  /* ----- opening ----- */

  const walk = createWalkOpening({
    ...{ win, root, store, hud, hands: allHands, log, calm, touch },
    canDraw: env.canDraw,
    makeStage: (hooks) => env.makeStage(hud.view, hooks),
  });
  const { keep, handOver } = env.options;
  const openFile = (file: File): Promise<void> =>
    walk.open({
      ...{ name: file.name, bytes: file.size, keep },
      read: () => readSplatPackage(file),
    });

  if (handOver !== null) {
    void walk.open({
      ...{ name: "", bytes: null, keep, startAt: handOver.stretch },
      read: async () => {
        const parts = await askForWalk(handOver);
        return parts === null ? null : openSplatParts(parts);
      },
    });
  }

  attachFileDrop({
    ...{ win, over: hud.over, signal: off.signal },
    file: (file) => void openFile(file),
  });

  /* ----- the store ----- */

  let way: string | null = null;
  const STILL = { touch, quiet: true, busy: false, dragged: false } as const;
  const render = (): void => {
    const s = store.getState();
    const wayNow = s.free?.way ?? null;
    if (wayNow !== way) {
      way = wayNow;
      log.line(way === null ? "back on the walk" : `moves freely: ${way}`);
    }
    // While a walk is in view its frames show the store, in step with the
    // camera.
    if (phaseOf(s) !== "view") hud.render(s, STILL);
    hud.offerLog(env.log.copyText() !== null);
  };
  const unsubscribe = store.subscribe(render);
  render();

  return {
    dispose: () => {
      unsubscribe();
      off.abort();
      hands.dispose();
      freeHands.dispose();
      walk.dispose();
      root.textContent = "";
    },
  };
}
