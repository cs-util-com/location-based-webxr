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
  type SplatPackageRead,
} from "../splat-view/read-splat-package.js";
import { askForWalk } from "./hand-over.js";
import { attachFreeHands } from "./free-hands.js";
import { attachHands } from "./viewer-hands.js";
import { mountHud } from "./viewer-hud.js";
import { createViewerLog } from "./viewer-log.js";
import type { ViewerOptions } from "./viewer-options.js";
import { type Show, type ShowDeps, startShow } from "./viewer-show.js";
import {
  initialViewerState,
  phaseOf,
  viewerActions as A,
  viewerReducer,
} from "./viewer-slice.js";
import { type TroubleKind, TROUBLE_OF_FILE } from "./viewer-words.js";
import { walkPath } from "./walk-path.js";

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

/** Whether the page's policy refused what the splat renderer cannot do
 *  without: its `blob:` workers or its WebAssembly. */
const stopsRenderer = (event: SecurityPolicyViolationEvent): boolean => {
  const { violatedDirective: rule, blockedURI: what } = event;
  return (
    (rule.startsWith("worker-src") && what.startsWith("blob")) ||
    (rule.startsWith("script-src") && what === "wasm-eval")
  );
};

const carriesFile = (event: DragEvent): boolean =>
  [...(event.dataTransfer?.types ?? [])].includes("Files");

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
  const { signal } = off;
  let show: Show | null = null;
  let openings = 0;
  /** Makes the picture of the open walk; again after it was lost. */
  let showAgain = (): void => {};

  const hud = mountHud(root, {
    choose: () => hud.pick(),
    file: (file) => void openFile(file),
    troubleAction: (does) => {
      if (does === "reload") win.location.reload();
      else if (does === "again") {
        dispatch(A.resumed());
        showAgain();
      } else hud.pick();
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
    onChange: () => show?.wake(),
  });

  const freeHands = attachFreeHands({
    ...{ view: hud.view, stick: hud.stick, glide: hud.glide, win, store },
    shown: () => show?.shown() ?? null,
    onChange: () => show?.wake(),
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
    const now = env.log.hasRun() ? [env.log.text()] : [];
    const before = env.log.kept.map((l) => `Another visit or tab:\n${l}`);
    const clipboard = win.navigator.clipboard as Clipboard | undefined;
    await copyWithFeedback(
      button,
      [...now, ...before].join("\n\n"),
      clipboard === undefined ? undefined : (t) => clipboard.writeText(t),
      { busy: "Copying", done: "Log copied", failed: "Could not copy" },
    );
    win.setTimeout(() => {
      button.textContent = "Copy log";
    }, 2500);
  }

  /* ----- opening ----- */

  const closeShow = (): void => {
    show?.dispose();
    show = null;
  };

  const css = (name: string): string =>
    win.getComputedStyle(root).getPropertyValue(name).trim() || "#888888";
  const colours: ShowDeps["colours"] = () => ({
    stage: {
      skyHigh: css("--sky-high"),
      skyLow: css("--sky-low"),
      skyGround: css("--sky-ground"),
      accent: css("--accent"),
    },
    looks: {
      good: css("--good"),
      weak: css("--weak"),
      poor: css("--poor"),
      missing: css("--none"),
      refused: css("--none"),
    },
  });

  async function open(
    source: { readonly name: string; readonly bytes: number | null },
    read: () => Promise<SplatPackageRead | null>,
    startAt: number | null,
  ): Promise<void> {
    const file = String(++openings);
    closeShow();
    log.opening(source.bytes);
    hud.cover(1);
    dispatch(A.opening({ file, name: source.name }));
    const stop = (kind: TroubleKind): void =>
      void dispatch(A.stopped({ file, kind }));
    if (!env.canDraw()) return stop("no-webgl");
    const opened = await read();
    if (file !== String(openings)) return;
    if (opened === null) return stop("gone");
    if (opened.kind === "refused") {
      const { kind, field } = opened.refusal;
      log.line(
        `file refused: ${kind}${field === undefined ? "" : ` (${field})`}`,
      );
      return stop(TROUBLE_OF_FILE[kind]);
    }
    const { manifest, readStretch } = opened;
    const { line, stretches } = manifest;
    const path = line === null ? null : walkPath(line);
    const lineDamaged =
      opened.lineDamaged || (path === null && (line ?? []).length > 0);
    log.opened(manifest, lineDamaged, env.options.keep);
    dispatch(
      A.opened({
        file,
        stretches,
        pieces: path?.pieces.map(({ fromM, toM }) => ({ fromM, toM })) ?? null,
        lineDamaged,
        startAt,
      }),
    );
    showAgain = () => {
      closeShow();
      try {
        show = startShow({
          ...{ store, file, readStretch, colours, hud, log },
          hands: allHands,
          ...{ calm, touch, win },
          path,
          makeStage: (hooks) => env.makeStage(hud.view, hooks),
        });
      } catch {
        stop("no-webgl");
        return;
      }
      show.repaint();
      const { width, height } = show.stage.drawnSize();
      log.drawing(show.stage.graphics, width, height);
    };
    showAgain();
  }

  const openFile = (file: File): Promise<void> =>
    open(
      { name: file.name, bytes: file.size },
      () => readSplatPackage(file),
      null,
    );

  const { handOver } = env.options;
  if (handOver !== null) {
    void open(
      { name: "", bytes: null },
      async () => {
        const parts = await askForWalk(handOver);
        return parts === null ? null : openSplatParts(parts);
      },
      handOver.stretch,
    );
  }

  /* ----- a file dropped anywhere ----- */

  let over = 0;
  win.addEventListener(
    "dragenter",
    (event) => {
      if (!carriesFile(event)) return;
      over++;
      hud.over(true);
    },
    { signal },
  );
  win.addEventListener(
    "dragleave",
    (event) => {
      if (carriesFile(event) && --over <= 0) hud.over(false);
    },
    { signal },
  );
  win.addEventListener("dragover", (e) => e.preventDefault(), { signal });
  win.addEventListener(
    "drop",
    (event) => {
      event.preventDefault();
      over = 0;
      hud.over(false);
      const file = event.dataTransfer?.files[0];
      if (file !== undefined) void openFile(file);
    },
    { signal },
  );

  /* ----- the window ----- */

  const repaint = (): void => show?.repaint();
  win.addEventListener("resize", repaint, { signal });
  win
    .matchMedia("(prefers-color-scheme: light)")
    .addEventListener("change", repaint, { signal });
  win.document.addEventListener(
    "visibilitychange",
    () => {
      if (env.log.hasRun()) log.hidden(win.document.hidden);
      show?.pause();
      show?.wake();
    },
    { signal },
  );
  // Where a page's policy forbids the renderer's workers, this is the only
  // thing that says so; without it the time limit has to run out.
  win.document.addEventListener(
    "securitypolicyviolation",
    (event) => {
      log.line(
        `the page's policy refused ${event.violatedDirective}: ${event.blockedURI}`,
      );
      const { file, stretches } = store.getState().view;
      // Once a stretch is loaded the renderer has all it needs.
      if (file === null || stretches.some((x) => x.status === "loaded")) return;
      if (stopsRenderer(event)) {
        dispatch(A.stopped({ file: file.id, kind: "stuck" }));
      }
    },
    { signal },
  );

  /* ----- the store ----- */

  let trouble: TroubleKind | null = null;
  let way: string | null = null;
  const STILL = { touch, quiet: true, busy: false, dragged: false } as const;
  const render = (): void => {
    const s = store.getState();
    if (s.trouble !== trouble) {
      trouble = s.trouble;
      if (trouble !== null) {
        log.trouble(trouble);
        // Not from inside the frame or the event that found it.
        queueMicrotask(() => {
          if (store.getState().trouble !== null) closeShow();
        });
      }
    }
    const wayNow = s.free?.way ?? null;
    if (wayNow !== way) {
      way = wayNow;
      log.line(way === null ? "back on the walk" : `moves freely: ${way}`);
    }
    // While a walk is in view its frames show the store, in step with the
    // camera.
    if (phaseOf(s) !== "view") hud.render(s, STILL);
    hud.offerLog(env.log.hasRun() || env.log.previous !== null);
  };
  const unsubscribe = store.subscribe(render);
  render();

  return {
    dispose: () => {
      unsubscribe();
      off.abort();
      hands.dispose();
      freeHands.dispose();
      closeShow();
      openings++;
      root.textContent = "";
    },
  };
}
