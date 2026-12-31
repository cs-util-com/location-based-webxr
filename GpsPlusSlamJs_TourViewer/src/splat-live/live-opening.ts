/**
 * What a chosen file opens on the live page, and what is in the picture: a
 * recording goes to the run; a saved splat takes the picture while the run
 * that is there steps aside, and gives it back.
 *
 * @see live-opening.ts.md
 */

import type { RunLog } from "../splat-trainer/run-log.js";
import type { GpuProbe } from "../splat-trainer/trainer-adapter.js";
import {
  readSplatPackage,
  type SplatPackageRead,
} from "../splat-view/read-splat-package.js";
import type { PackageStretch } from "../splat-view/splat-package-format.js";
import { KEPT_STRETCHES } from "../splat-viewer/near-stretches.js";
import { walkPath } from "../splat-viewer/walk-path.js";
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
  canSave,
  canTakeScan,
  canWalk,
  isOver,
  liveActions as A,
  type LiveState,
  type Refusal,
} from "./live-slice.js";
import { sortFile } from "./sort-file.js";

type OpenedRun = Pick<LiveRun, "open" | "stepAside" | "comeForward" | "walk">;

export interface LiveOpeningDeps extends Pick<
  WalkOpeningDeps,
  "win" | "root" | "canDraw" | "makeStage" | "calm"
> {
  readonly store: {
    getState(): { readonly live: LiveState; readonly viewer: ViewerState };
    dispatch: ShowDeps["store"]["dispatch"] &
      ((action: ReturnType<(typeof A)[keyof typeof A]>) => unknown);
    subscribe(listener: () => void): () => void;
  };
  readonly page: Pick<LivePage, "view" | "glide" | "cover" | "edges">;
  readonly log: RunLog;
  /** The most stretches of a saved splat held at once. */
  readonly keep: number;
  readonly probe: () => Promise<GpuProbe>;
  /** The run, or null while nothing of it is loaded. */
  readonly run: () => OpenedRun | null;
  /** Loads what makes splats; rejects where it cannot be fetched. */
  readonly make: () => Promise<OpenedRun>;
}

/** Says that a file is a scan of this phone. */
interface OfScan {
  readonly scan: string;
  /** Asked once everything is loaded, and what an earlier visit left is known
   *  for sure: whether it may be opened beside that. */
  readonly may: () => boolean;
}

export interface LiveOpening {
  /** A file was chosen or dropped, or a scan is opened; nothing where none can
   *  be opened now. */
  choose(file: File, its?: OfScan): Promise<void>;
  /** Makes the picture of the saved splat anew after it was lost. */
  again(): void;
  /** The line's button, also of a run: walks on by itself, or stops. */
  play(): void;
  /** The line's slider, metres from the start of the walk. */
  slideTo(atM: number): void;
  /** "Back to start": leaves the saved splat, or the walk through a run's
   *  pieces. False where neither is open. */
  leave(): boolean;
  dispose(): void;
}

/** Where the walk begins, in the recording's metres. */
const startOf = (stretches: readonly PackageStretch[]): number =>
  Math.min(...stretches.map((s) => s.fromM));

/** Metres from there to where somebody stands. */
const placeOn = (s: ViewerState): number => s.atM - scaleOf(s).fromM;

/** How long the walk through a run's pieces is; null where its line leads
 *  nowhere. */
function lengthOf(opened: SplatPackageRead | null): number | null {
  if (opened?.kind !== "read") return null;
  const { line, stretches } = opened.manifest;
  const path = line === null ? null : walkPath(line);
  const leads = path?.pieces.some((p) =>
    stretches.some(
      (s) =>
        s.splat !== null && Math.min(p.toM, s.toM) > Math.max(p.fromM, s.fromM),
    ),
  );
  if (leads !== true) return null;
  return Math.max(...stretches.map((s) => s.toM)) - startOf(stretches);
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
  /** The slider was moved last: the camera keeps up with it at any speed. */
  let slides = false;
  /** The log of the run that stepped aside. */
  let runLog: string | null = null;

  const walk = createWalkOpening({
    ...{ win, root: deps.root, store: viewer, log: createViewerLog(log) },
    ...{ canDraw: deps.canDraw, makeStage: deps.makeStage },
    ...{ calm: deps.calm, cover: page.cover, edges: page.edges },
    hands: {
      tick: (dt) => hands?.tick(dt),
      busy: () => hands?.busy() ?? false,
      dragged: () => slides,
    },
  });

  /** The picture is the walk's from now on. */
  function enter(): void {
    if (hands !== null) return;
    deps.run()?.stepAside();
    hands = attachFreeHands({
      ...{ view: page.view, glide: page.glide, win },
      ...{ store: viewer, leavesAtTouch: true },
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
  /* ----- the finished pieces of a run ----- */

  /** Through what is finished, from this place on. */
  function enterWalk(from: { atM: number; walking: boolean }): void {
    const opened = canWalk(live()) ? deps.run()?.walk() : null;
    if (!opened || opened.kind === "refused") return;
    enter();
    // While it is only held, the trainer keeps its share of the memory.
    const { keep } = deps;
    void walk.open({
      ...{ bytes: null },
      keep: isOver(live())
        ? keep
        : Math.min(keep, KEPT_STRETCHES.besideTrainer),
      read: () => Promise.resolve(opened),
      from: { ...from, atM: startOf(opened.manifest.stretches) + from.atM },
    });
    store.dispatch(A.walkEntered());
  }
  /** `forward`: the run's own picture comes back. */
  function leaveWalk({ failed = false, atM = 0 } = {}, forward = true): void {
    clear();
    store.dispatch(A.walkLeft({ failed, atM }));
    if (forward) void deps.run()?.comeForward();
  }

  /** What the line was offered for last; "" for none. */
  let offeredFor = "";
  /** The run may not have noted its newest splat yet when the store tells of
   *  it. */
  const offer = (): void => {
    if (disposed || offeredFor === "" || live().walks) return;
    const opened = deps.run()?.walk() ?? null;
    store.dispatch(A.walkOffered(lengthOf(opened)));
  };
  const follow = (): void => {
    const s = live();
    const now = canSave(s)
      ? [...s.finished, isOver(s) && s.kept?.step, s.phase, s.piece].join()
      : "";
    if (s.walks) {
      const failed = viewer.getState().trouble !== null;
      // It calculates again, or the run has another picture.
      if (now === "") leaveWalk();
      // Another piece is over, which the walk does not have.
      else if (failed || now !== offeredFor)
        leaveWalk({ failed, atM: placeOn(viewer.getState()) });
      return;
    }
    if (now === offeredFor) return;
    offeredFor = now;
    if (now !== "") queueMicrotask(offer);
    else if (s.walk !== null) store.dispatch(A.walkOffered(null));
  };
  const unsubscribe = store.subscribe(follow);
  follow();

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
    async choose(file, its) {
      const wasAtStart = live().phase === "start";
      const may = (s: LiveState): boolean =>
        canOpen(s) || (its !== undefined && canTakeScan(s));
      // Closing the file dialog can start a look for an earlier splat, and the
      // file arrives in the middle of it.
      if (!may(live()) && may({ ...live(), earlier: "none" })) await looked();
      if (disposed || !may(live()) || live().sorting) return;
      store.dispatch(A.sortingStarted(its && "scan"));
      const kind = await sortFile(file);
      if (disposed) return;
      if (kind === "saved") {
        if (live().open !== "saved") runLog = log.hasRun() ? log.text() : null;
        if (live().walks) leaveWalk({}, false);
        enter();
        store.dispatch(A.sorted("saved"));
        return walk.open({
          ...{ bytes: file.size, keep: deps.keep },
          read: () => readSplatPackage(file),
        });
      }
      if (kind !== "recording") return turnAway(fileRefusal(kind), kind);
      const found = await deps.probe();
      if (disposed) return;
      const refusal = deviceRefusal(found);
      if (refusal !== null) return turnAway(refusal, found.kind);
      const run = await deps.make().catch(() => null);
      if (disposed) return;
      if (run === null) return turnAway(NOT_LOADED, "the trainer's code");
      // It looks into the storage once more, as another tab may have left a run.
      await looked();
      if (disposed) return;
      const unseen = wasAtStart || live().open === "saved";
      if (live().open === "saved") leaveSaved();
      if (live().walks) leaveWalk({}, false);
      store.dispatch(A.sorted("recording"));
      // A run nobody has seen is shown first, and replaced by the next choice.
      if (unseen && live().phase !== "start") {
        log.line("recording not opened: a run that is not saved is there");
        return run.comeForward();
      }
      if (its?.may() === false) {
        log.line("scan not opened: an earlier splat may be here");
        return;
      }
      return run.open(file, its?.scan);
    },
    play() {
      slides = false;
      const { open, walks, walk: line } = live();
      if (open === "saved" || walks) store.dispatch(V.playPressed());
      else if (line !== null) enterWalk({ atM: line.atM, walking: true });
    },
    slideTo(atM) {
      slides = true;
      const { open, walks } = live();
      if (open !== "saved" && !walks) return enterWalk({ atM, walking: false });
      const { fromM } = scaleOf(viewer.getState());
      store.dispatch(V.slidTo(fromM + atM));
    },
    again: () => walk.again(),
    leave() {
      if (live().sorting) return false;
      if (live().walks) {
        leaveWalk();
        return true;
      }
      if (live().open !== "saved") return false;
      leaveSaved();
      void deps.run()?.comeForward();
      return true;
    },
    dispose() {
      disposed = true;
      unsubscribe();
      hands?.dispose();
      walk.dispose();
    },
  };
}
