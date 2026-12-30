/**
 * What a chosen file opens on the live page, and what is in the picture: a
 * recording goes to the run; a saved splat takes the picture while the run
 * that is there steps aside, and gives it back.
 *
 * @see live-opening.ts.md
 */

import type { RunLog } from "../splat-trainer/run-log.js";
import type { GpuProbe } from "../splat-trainer/trainer-adapter.js";
import { readSplatPackage } from "../splat-view/read-splat-package.js";
import { attachFreeHands, type FreeHands } from "../splat-viewer/free-hands.js";
import { createViewerLog } from "../splat-viewer/viewer-log.js";
import type { ShowDeps } from "../splat-viewer/viewer-show.js";
import {
  scaleOf,
  viewerActions as V,
  type ViewerState,
} from "../splat-viewer/viewer-slice.js";
import {
  createWalkOpening,
  type WalkOpeningDeps,
} from "../splat-viewer/walk-opening.js";
import type { LivePage } from "./live-page.js";
import { deviceRefusal, fileRefusal, NOT_LOADED } from "./live-refusals.js";
import type { LiveRun } from "./live-run.js";
import {
  canOpen,
  liveActions as A,
  type LiveState,
  type Refusal,
} from "./live-slice.js";
import { sortFile } from "./sort-file.js";

type OpenedRun = Pick<LiveRun, "open" | "stepAside" | "comeForward">;

export interface LiveOpeningDeps extends Pick<
  WalkOpeningDeps,
  "win" | "root" | "canDraw" | "makeStage" | "calm" | "touch"
> {
  readonly store: {
    getState(): { readonly live: LiveState; readonly viewer: ViewerState };
    dispatch: ShowDeps["store"]["dispatch"] &
      ((action: ReturnType<(typeof A)[keyof typeof A]>) => unknown);
    subscribe(listener: () => void): () => void;
  };
  readonly page: Pick<LivePage, "view" | "stick" | "glide" | "cover" | "edges">;
  readonly log: RunLog;
  /** The most stretches of a saved splat held at once. */
  readonly keep: number;
  readonly probe: () => Promise<GpuProbe>;
  /** The run, or null while nothing of it is loaded. */
  readonly run: () => OpenedRun | null;
  /** Loads what makes splats; rejects where it cannot be fetched. */
  readonly make: () => Promise<OpenedRun>;
}

export interface LiveOpening {
  /** A file was chosen or dropped; nothing where none can be opened now. */
  choose(file: File): Promise<void>;
  /** Makes the picture of the saved splat anew after it was lost. */
  again(): void;
  /** The line's button: walks on by itself, or stops. */
  play(): void;
  /** The line's slider, metres from the start of the walk. */
  slideTo(atM: number): void;
  /** "Back to start": leaves the saved splat. False where none is open. */
  leave(): boolean;
  dispose(): void;
}

export function createLiveOpening(deps: LiveOpeningDeps): LiveOpening {
  const { store, page, log, win } = deps;
  const live = (): LiveState => store.getState().live;
  const viewer: ShowDeps["store"] = {
    getState: () => store.getState().viewer,
    dispatch: store.dispatch,
    subscribe: (heard) => store.subscribe(heard),
  };
  let disposed = false;
  /** Only while a walk is in the picture: the run's view has its own. */
  let hands: FreeHands | null = null;
  /** The log of the run that stepped aside. */
  let runLog: string | null = null;

  const walk = createWalkOpening({
    ...{ win, root: deps.root, store: viewer, log: createViewerLog(log) },
    ...{ canDraw: deps.canDraw, makeStage: deps.makeStage },
    ...{ calm: deps.calm, touch: deps.touch },
    hud: {
      // The page shows the store at each change of it.
      ...{ render() {}, place() {} },
      ...{ cover: page.cover, edges: page.edges },
    },
    hands: {
      tick: (dt) => hands?.tick(dt),
      busy: () => hands?.busy() ?? false,
      dragged: () => false,
    },
  });

  /** The picture is the walk's from now on. */
  function enter(): void {
    if (hands !== null) return;
    deps.run()?.stepAside();
    hands = attachFreeHands({
      ...{ view: page.view, stick: page.stick, glide: page.glide, win },
      ...{ store: viewer, turnAtTap: true, leavesAtTouch: true },
      shown: () => walk.show()?.shown() ?? null,
      onChange: () => walk.show()?.wake(),
    });
  }
  /** The picture is free. */
  function clear(): void {
    walk.close();
    hands?.dispose();
    hands = null;
  }

  function leaveSaved(): void {
    clear();
    if (runLog !== null) log.resume(`${runLog}\n${log.text()}`);
    runLog = null;
    store.dispatch(A.savedClosed());
  }
  /** Resolves once it is known what an earlier visit left. */
  const looked = (): Promise<void> =>
    new Promise((resolve) => {
      const isDone = (): boolean =>
        !["looking", "opening"].includes(live().earlier);
      if (isDone()) return resolve();
      const off = store.subscribe(() => {
        if (!isDone()) return;
        off();
        resolve();
      });
    });
  const turnAway = (refusal: Refusal, why: string): void => {
    log.line(`file refused: ${why}`);
    if (live().open === "saved") {
      leaveSaved();
      void deps.run()?.comeForward();
    }
    store.dispatch(A.turnedAway(refusal));
  };

  return {
    async choose(file) {
      if (!canOpen(live())) return;
      store.dispatch(A.sortingStarted());
      const kind = await sortFile(file);
      if (disposed) return;
      if (kind === "saved") {
        if (live().open !== "saved") runLog = log.hasRun() ? log.text() : null;
        enter();
        store.dispatch(A.sorted("saved"));
        return walk.open({
          ...{ name: file.name, bytes: file.size, keep: deps.keep },
          read: () => readSplatPackage(file),
        });
      }
      if (kind !== "recording") return turnAway(fileRefusal(kind), kind);
      const found = await deps.probe();
      if (disposed) return;
      const refusal = deviceRefusal(found);
      if (refusal !== null) return turnAway(refusal, found.kind);
      const wasAtStart = live().phase === "start";
      const run = await deps.make().catch(() => null);
      if (disposed) return;
      if (run === null) return turnAway(NOT_LOADED, "the trainer's code");
      // It looks into the storage once more, as another tab may have left a run.
      await looked();
      if (disposed) return;
      if (live().open === "saved") leaveSaved();
      store.dispatch(A.sorted("recording"));
      // Then that one is shown, and not replaced unseen.
      if (wasAtStart && live().phase !== "start") return;
      return run.open(file);
    },
    play: () => void store.dispatch(V.playPressed()),
    slideTo(atM) {
      const { fromM } = scaleOf(viewer.getState());
      store.dispatch(V.slidTo(fromM + atM));
    },
    again: () => walk.again(),
    leave() {
      if (live().open !== "saved" || live().sorting) return false;
      leaveSaved();
      void deps.run()?.comeForward();
      return true;
    },
    dispose() {
      disposed = true;
      hands?.dispose();
      walk.dispose();
    },
  };
}
