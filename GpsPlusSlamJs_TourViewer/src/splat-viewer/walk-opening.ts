/**
 * Opens a splat package into a page's picture and keeps it there: reads it,
 * puts what it holds into the store, starts the walk in motion, and makes the
 * picture anew after it was lost. Shared by the pages that show a saved splat.
 *
 * @see walk-opening.ts.md
 */

import type { SplatPackageRead } from "../splat-view/read-splat-package.js";
import type { ViewerLog } from "./viewer-log.js";
import { type Show, type ShowDeps, startShow } from "./viewer-show.js";
import { viewerActions as A } from "./viewer-slice.js";
import { type TroubleKind, TROUBLE_OF_FILE } from "./viewer-words.js";
import { walkPath } from "./walk-path.js";

export interface WalkOpeningDeps extends Pick<
  ShowDeps,
  "store" | "makeStage" | "hud" | "hands" | "calm" | "touch"
> {
  readonly win: Window;
  /** The element whose styles hold the colours. */
  readonly root: HTMLElement;
  readonly log: ViewerLog;
  /** Whether the browser can draw at all. */
  readonly canDraw: () => boolean;
}

/** What is opened. */
interface WalkSource {
  readonly name: string;
  /** Null for one that is no file. */
  readonly bytes: number | null;
  /** The page made it itself, and its log goes on. */
  readonly ownWork?: true;
  /** Null where nobody answers. */
  readonly read: () => Promise<SplatPackageRead | null>;
  /** The most stretches held at once. */
  readonly keep: number;
  /** The stretch to begin at. */
  readonly startAt?: number | null;
  /** The place to begin at instead. */
  readonly from?: { readonly atM: number; readonly walking: boolean };
}

export interface WalkOpening {
  /** Ends the one before. Never rejects: what is wrong is the store's
   *  `trouble`. */
  open(source: WalkSource): Promise<void>;
  /** After the picture was lost: at the same place. */
  again(): void;
  /** Null while nothing is shown. */
  show(): Show | null;
  /** Takes the picture away; what is still read changes nothing. */
  close(): void;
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

export function createWalkOpening(deps: WalkOpeningDeps): WalkOpening {
  const { win, root, store, hud, hands, log, calm, touch } = deps;
  const off = new AbortController();
  const { signal } = off;
  let show: Show | null = null;
  let openings = 0;
  /** The opening that is on, or null. */
  let current: string | null = null;
  /** Makes the picture of the open walk; again after it was lost. */
  let makeShow = (): void => {};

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

  const closeShow = (): void => {
    show?.dispose();
    show = null;
  };

  async function open(source: WalkSource): Promise<void> {
    const file = (current = `walk ${String(++openings)}`);
    closeShow();
    if (source.ownWork) log.walking();
    else log.opening(source.bytes);
    hud.cover(1);
    const { name, keep, startAt = null, from } = source;
    store.dispatch(A.opening({ file, name, keep }));
    const stop = (kind: TroubleKind): void =>
      void store.dispatch(A.stopped({ file, kind }));
    if (!deps.canDraw()) return stop("no-webgl");
    const opened = await source.read();
    if (file !== current) return;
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
    log.opened(manifest, lineDamaged, keep);
    store.dispatch(
      A.opened({
        ...{ file, stretches, lineDamaged, startAt },
        pieces: path?.pieces.map(({ fromM, toM }) => ({ fromM, toM })) ?? null,
        ...(from === undefined ? {} : { from }),
      }),
    );
    makeShow = () => {
      closeShow();
      try {
        show = startShow({
          ...{ store, file, readStretch, colours, hud, log, hands },
          ...{ calm, touch, win, path, makeStage: deps.makeStage },
        });
      } catch {
        stop("no-webgl");
        return;
      }
      show.repaint();
      const { width, height } = show.stage.drawnSize();
      log.drawing(show.stage.graphics, width, height);
    };
    makeShow();
  }

  const repaint = (): void => show?.repaint();
  win.addEventListener("resize", repaint, { signal });
  win
    .matchMedia("(prefers-color-scheme: light)")
    .addEventListener("change", repaint, { signal });
  win.document.addEventListener(
    "visibilitychange",
    () => {
      if (current !== null) log.hidden(win.document.hidden);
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
      if (file === null || file.id !== current) return;
      // Once a stretch is loaded the renderer has all it needs.
      if (stretches.some((x) => x.status === "loaded")) return;
      if (stopsRenderer(event)) {
        store.dispatch(A.stopped({ file: file.id, kind: "stuck" }));
      }
    },
    { signal },
  );

  let trouble: TroubleKind | null = null;
  const unsubscribe = store.subscribe(() => {
    const now = current === null ? null : store.getState().trouble;
    if (now === trouble) return;
    trouble = now;
    if (trouble === null) return;
    log.trouble(trouble);
    // Not from inside the frame or the event that found it.
    queueMicrotask(() => {
      if (current !== null && store.getState().trouble !== null) closeShow();
    });
  });

  const close = (): void => {
    current = null;
    trouble = null;
    closeShow();
    hud.cover(0);
  };
  return {
    open,
    again: () => {
      store.dispatch(A.resumed());
      makeShow();
    },
    show: () => show,
    close,
    dispose: () => {
      unsubscribe();
      off.abort();
      close();
    },
  };
}
