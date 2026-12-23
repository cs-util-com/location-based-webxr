/**
 * When the link's hands-off orbit (`orbit=<seconds>`) starts: once the boot
 * has landed AND a full city mesh is drawn, then once the forests are drawn
 * (`forest-settled.ts`). Until then the view shows `data-orbit="waiting"`.
 *
 * The boot comes first because, with the forests off, nothing else holds
 * the orbit: started with the page, its frames would time the boot's load
 * rather than the drawing a phone sample is for. The drawn city comes too,
 * because the boot resolves without one: its refresh returns normally after
 * a failed city build, a caught fetch error and a superseded run. So the
 * page says when a full mesh lands (`cityDrawn`), and the orbit waits for
 * the later of the two, however late, never for an empty scene. By then a
 * forests-on layer has been asked for the city's tiles (`dataChanged()`
 * with the full mesh), so the forest wait reads the real state.
 *
 * The same moment is when the woods governor may judge the phone instead of
 * the load (`startWoodsOverAfterLoad`).
 *
 * @see boot-orbit.ts.md
 */

import type { OrbitCue } from "./building-view.js";
import type { ForestProgress, ForestSettledQueue } from "./forest-settled.js";

/** The part of `BuildingView` the boot orbit drives. */
interface OrbitView {
  markOrbitWaiting(): void;
  startOrbit(seconds: number, cue?: OrbitCue): void;
}

/** The part of `BuildingView` the woods governor's fresh start drives. */
interface WoodsView {
  /** True when the forests are thinned now, so a frame must draw them. */
  startWoodsOver(): boolean;
  repaint(): void;
}

/** What both starts below wait for. */
export interface FirstLoad {
  /** Settles when the boot's first refresh and terrain load have ended. */
  readonly boot: Promise<unknown>;
  /** The queue `main.ts` feeds with the forest layer's state changes. */
  readonly forests: ForestSettledQueue;
  /** The forest layer's progress now; read once boot and city are in. */
  readonly progress: () => ForestProgress;
}

export interface BootOrbitOptions extends FirstLoad {
  readonly view: OrbitView;
  readonly seconds: number;
  /** Run once that many seconds into the turn (`groundswitch`). */
  readonly cue?: OrbitCue;
}

/** What the page tells the waiting orbit. */
export interface BootOrbit {
  /** A full city mesh has landed; calls after the first change nothing. */
  cityDrawn(): void;
}

/**
 * Runs `run` once, when the boot has landed, a city is drawn and the forests
 * are drawn, in whatever order the first two come. A rejected boot never
 * runs it; the failure itself is the boot's own handler's to report, so it
 * is not rethrown here.
 */
function afterFirstLoad(
  { boot, forests, progress }: FirstLoad,
  run: () => void,
): BootOrbit {
  let booted = false;
  let drawn = false;
  let queued = false;
  const queueOnce = () => {
    if (!booted || !drawn || queued) return;
    queued = true;
    forests.whenSettled(progress(), run);
  };
  void boot.then(
    () => {
      booted = true;
      queueOnce();
    },
    () => undefined,
  );
  return {
    cityDrawn() {
      drawn = true;
      queueOnce();
    },
  };
}

/**
 * Starts the woods governor over {@link afterFirstLoad}: it judged the load's
 * slow frames until then. The fresh start takes effect at the next frame,
 * and the page may be at rest by then, so it asks for one where the forests
 * are thinned; without it they would stay so until somebody moved the view.
 * With the full forests drawn, that frame would show nothing new.
 */
export function startWoodsOverAfterLoad({
  view,
  ...load
}: FirstLoad & { readonly view: WoodsView }): BootOrbit {
  return afterFirstLoad(load, () => {
    if (view.startWoodsOver()) view.repaint();
  });
}

/**
 * Starts the world around the city (`?world`) {@link afterFirstLoad}. The
 * boot's end is told too, however it ended: without a city nothing starts,
 * and the world must not wait for that start.
 */
export function startWorldAfterLoad({
  world,
  ...load
}: FirstLoad & {
  readonly world: { start(): void; bootEnded(): void };
}): BootOrbit {
  const waiting = afterFirstLoad(load, () => {
    world.start();
  });
  const ended = () => {
    world.bootEnded();
  };
  void load.boot.then(ended, ended);
  return waiting;
}

/**
 * The orbit's view with the globe around the city. The turn keeps the
 * distance it starts with, so where `waits` says so it starts only once the
 * globe is drawn or has failed.
 */
export function orbitBesideGlobe(
  view: OrbitView,
  world: { whenDrawn(run: () => void): void },
  waits: () => boolean,
): OrbitView {
  return {
    markOrbitWaiting: () => {
      view.markOrbitWaiting();
    },
    startOrbit: (seconds, cue) => {
      const start = () => {
        view.startOrbit(seconds, cue);
      };
      if (waits()) world.whenDrawn(start);
      else start();
    },
  };
}

/** Shows the orbit waiting at once, then starts it {@link afterFirstLoad}. */
export function startOrbitAfterBoot(options: BootOrbitOptions): BootOrbit {
  const { view, seconds, cue } = options;
  view.markOrbitWaiting();
  return afterFirstLoad(options, () => {
    if (cue === undefined) view.startOrbit(seconds);
    else view.startOrbit(seconds, cue);
  });
}
